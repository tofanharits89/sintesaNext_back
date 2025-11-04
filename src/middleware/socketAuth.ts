/**
 * Simplified Socket.IO Authentication Middleware
 *
 * Following Socket.IO best practices using io.engine.use() with onlyForHandshake pattern
 * Single source of truth for socket authentication
 */

import logger from "../config/logger.js";
import { User } from "../models/index.js";
import { COOKIE_NAMES } from "../config/cookies.js";
import { getSessionBySid, touchSession } from "../services/sessionStore.js";
import { SessionTimeoutManager, getSessionConfig } from "../config/sessionConfig.js";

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
function extractSid(req: any): string | null {
  const cookieHeader = req.headers?.cookie;
  if (!cookieHeader) return null;
  const cookies = cookieHeader.split(';').map((c: string) => c.trim());
  const sidPair = cookies.find((c: string) => c.startsWith(`${COOKIE_NAMES.SID}=`));
  if (!sidPair) return null;
  const value = sidPair.split('=')[1] || '';
  try { return decodeURIComponent(value); } catch { return value; }
}

/**
 * Unified authentication middleware for Socket.IO
 * Combines JWT verification and user validation in a single pass
 */
async function socketAuthMiddleware(req: AuthenticatedRequest, res: any, next: any) {
  try {
    const sid = extractSid(req);
    if (!sid) {
      logger.warn("[Socket Auth] No session cookie provided");
      return next(new Error("Authentication required"));
    }

    const session = await getSessionBySid(String(sid));
    if (!session) {
      logger.warn("[Socket Auth] Session not found");
      return next(new Error("Session invalidated"));
    }

    if (Date.now() >= session.absoluteExpiresAt) {
      logger.warn(`[Socket Auth] Session expired for user ${session.userId}`);
      return next(new Error("Session expired"));
    }

    const sessionConfig = getSessionConfig(session.role, session.rememberMe);
    const lastActivityAt = new Date(session.lastActivity);
    if (SessionTimeoutManager.isSessionInactive(lastActivityAt, sessionConfig)) {
      logger.warn(`[Socket Auth] Session inactive timeout exceeded for user ${session.userId}`);
      return next(new Error("Session inactive timeout exceeded"));
    }

    const user = await User.findByPk(session.userId);
    if (!user) {
      logger.warn(`[Socket Auth] User not found: ${session.userId}`);
      return next(new Error("User not found"));
    }

    if (user.status !== "active") {
      logger.warn(`[Socket Auth] User not active: ${user.id} (${user.status})`);
      return next(new Error("User account is not active"));
    }

    // Single-session enforced server-side; if session exists, accept

    try {
      await touchSession(String(session.sid), user.role);
    } catch (error: any) {
      logger.warn("[Socket Auth] Failed to refresh session activity", {
        userId: user.id,
        error: error?.message,
      });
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

export { onlyForHandshake, extractSid };
