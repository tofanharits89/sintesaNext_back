/**
 * Simplified Socket.IO Authentication Middleware
 *
 * Following Socket.IO best practices using io.engine.use() with onlyForHandshake pattern
 * Single source of truth for socket authentication
 */

import logger from "../config/logger.js";
import { verifyAccessToken } from "../utils/jwt.js";
import { User } from "../models/index.js";
import { createHash } from "crypto";
import { sessionCache } from "../modules/auth/services/session/config.js";

type AuthenticatedRequest = any & {
  user?: any;
  userId?: string;
};

/**
 * Helper function to apply middleware only during handshake
 * Follows Socket.IO documentation pattern
 * Handles async middleware properly to prevent unhandled promise rejections
 */
function onlyForHandshake(middleware: (req: any, res: any, next: any) => void | Promise<void>) {
  return (req: any, res: any, next: any) => {
    const isHandshake = req._query.sid === undefined;
    if (isHandshake) {
      // Handle async middleware properly
      Promise.resolve()
        .then(() => middleware(req, res, next))
        .catch((error: any) => {
          logger.error("[Socket Auth] Unhandled error in middleware:", error);
          // Always use next() for errors in Engine.IO middleware
          if (typeof next === "function") {
            next(error);
          }
        });
    } else {
      next();
    }
  };
}

/**
 * Extract authentication token from request
 * Priority: Authorization header -> cookies -> auth object
 */
function extractAuthToken(req: any): string | null {
  // Try Authorization header first (preferred method)
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (typeof authHeader === "string" && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  // Try auth object (Socket.IO client can pass token here)
  if (req.auth?.token) {
    return req.auth.token;
  }

  // Try cookies (httpOnly cookie from browser)
  const cookieHeader = req.headers?.cookie;
  if (cookieHeader) {
    const cookies = cookieHeader.split(";").reduce((acc: any, cookie: string) => {
      const [key, value] = cookie.trim().split("=");
      if (key && value) {
        acc[key] = decodeURIComponent(value);
      }
      return acc;
    }, {});

    // Try common cookie names
    const token =
      cookies.accessToken ||
      cookies.access_token ||
      cookies.authToken ||
      cookies.auth_token ||
      cookies.token;
    if (token) {
      logger.debug("[Socket Auth] Token extracted from cookie");
      return token;
    }
  }

  return null;
}

/**
 * Unified authentication middleware for Socket.IO
 * Combines JWT verification and user validation in a single pass
 */
async function socketAuthMiddleware(req: AuthenticatedRequest, res: any, next: any) {
  try {
    const token = extractAuthToken(req);
    if (!token) {
      logger.warn("[Socket Auth] No authentication token provided");
      return next(new Error("Authentication required"));
    }

    // Verify JWT token
    const verification = await verifyAccessToken(token);
    if (!verification?.payload?.userId) {
      logger.warn("[Socket Auth] Invalid token payload");
      return next(new Error("Invalid authentication token"));
    }

    // Get user from database
    const user = await User.findByPk(verification.payload.userId);
    if (!user) {
      logger.warn(`[Socket Auth] User not found: ${verification.payload.userId}`);
      return next(new Error("User not found"));
    }

    if (user.status !== "active") {
      logger.warn(`[Socket Auth] User not active: ${verification.payload.userId} (${user.status})`);
      return next(new Error("User account is not active"));
    }

    // Enforce single-session via cache mapping
    // CRITICAL: Check BOTH mappings - if either fails, reject immediately
    try {
      const tokenHash = createHash("sha256").update(token).digest("hex");
      
      const [currentSessionHash, activeUserId] = await Promise.all([
        sessionCache.get(`user_session:${verification.payload.userId}`),
        sessionCache.get(`token_active:${tokenHash}`)
      ]);

      // First check: Is this token still marked as active?
      if (!activeUserId || activeUserId !== String(user.id)) {
        logger.warn(
          `[Socket Auth] Token not active for user ${verification.payload.userId}: tokenActive=${activeUserId}, user=${user.id}`,
        );
        return next(new Error("Session invalidated"));
      }

      // Second check: Is this the current session for this user?
      if (!currentSessionHash || currentSessionHash !== tokenHash) {
        logger.warn(
          `[Socket Auth] Session mapping mismatch for user ${verification.payload.userId}: expected=${currentSessionHash?.toString()?.slice(0,12)}..., got=${tokenHash.slice(0,12)}...`,
        );
        // Proactively clean up stale token
        await sessionCache.del(`token_active:${tokenHash}`).catch(() => {});
        return next(new Error("Session invalidated"));
      }
    } catch (e: any) {
      logger.warn(`[Socket Auth] Session mapping check failed: ${e.message}`);
      return next(new Error("Authentication failed"));
    }

    // Attach user data to request for later use
    req.userId = user.id;
    req.user = {
      id: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
      kd_kanwil: user.kd_kanwil,
      nm_kanwil: user.nm_kanwil,
      kd_kppn: user.kd_kppn,
      nm_kppn: user.nm_kppn,
      status: user.status,
    };

    logger.debug(`[Socket Auth] Authentication successful for ${user.username} (${user.id})`);
    next();
  } catch (error: any) {
    logger.error("[Socket Auth] Authentication error:", {
      error: error.message,
      errorType: error.name,
    });

    // Handle JWT errors properly
    const isExpired =
      error.type === "EXPIRED" ||
      error.message?.includes("expired") ||
      error.name === "TokenExpiredError";
    const errorMessage = isExpired ? "Token expired" : "Authentication failed";

    return next(new Error(errorMessage));
  }
}

/**
 * Setup authentication middleware using Socket.IO best practices
 * Uses io.engine.use() with onlyForHandshake pattern
 */
export function setupSocketAuthentication(io: any) {
  logger.info("Setting up simplified Socket.IO authentication middleware");

  // Apply unified authentication middleware only during handshake
  io.engine.use(onlyForHandshake(socketAuthMiddleware));

  // Set up socket middleware to transfer user data from request to socket
  io.use(async (socket: any, next: any) => {
    try {
      const req = socket.request as AuthenticatedRequest;

      if (!req.userId || !req.user) {
        logger.warn("[Socket Auth] Missing user data in request", {
          hasUserId: !!req.userId,
          hasUser: !!req.user,
          socketId: socket.id,
        });
        return next(new Error("Authentication failed - missing user data"));
      }

      // Attach to socket handshake and socket directly
      socket.handshake.userId = req.userId;
      socket.handshake.user = req.user;
      socket.user = req.user;
      socket.userId = req.userId;

      logger.debug(
        `[Socket Auth] Socket authenticated for user ${req.user.username} (${socket.id})`,
      );
      next();
    } catch (error) {
      logger.error("[Socket Auth] Socket middleware error:", error);
      next(new Error("Authentication failed"));
    }
  });

  logger.info("Socket.IO authentication middleware configured successfully");
}

export { onlyForHandshake, extractAuthToken };
