/**
 * Simplified Socket.IO Authentication Middleware
 *
 * Following Socket.IO best practices using io.engine.use() with onlyForHandshake pattern
 * Single source of truth for socket authentication
 */

import logger from "../config/logger.js";
import { User } from "../models/index.js";
import { COOKIE_NAMES } from "../config/cookies.js";
import { getSessionBySid, touchSession } from "../services/infrastructure/session/sessionStore.js";
import { SessionTimeoutManager, getSessionConfig } from "../config/sessionConfig.js";
import { createUserContext } from "../utils/userContext.js";

type AuthenticatedRequest = any & {
  user?: any;
  userId?: string;
  sessionCreatedAt?: number;
};

/**
 * Helper function to apply middleware only during handshake
 * Follows Socket.IO documentation pattern
 * Properly blocks handshake until auth completes
 */
function onlyForHandshake(middleware: (req: any, res: any, next: any) => Promise<void>) {
  return (req: any, res: any, next: any) => {
    const isHandshake = req._query.sid === undefined;
    if (isHandshake) {
      // Properly await async middleware to block handshake
      middleware(req, res, next).catch((error: any) => {
        logger.error("[Socket Auth] Authentication failed:", error);
        // Pass error to reject handshake
        const err = new Error("Authentication required");
        (err as any).data = { code: "AUTH_REQUIRED", reason: error?.message };
        next(err);
      });
    } else {
      next();
    }
  };
}

/**
 * Validate session ID format
 * Session IDs are 64-character hex strings (32 bytes)
 * Prevents session fixation attacks from malformed cookies
 */
function isValidSidFormat(sid: string | null | undefined): boolean {
  if (!sid || typeof sid !== 'string') {
    return false;
  }

  // Check length: 64 characters (32 bytes hex)
  if (sid.length !== 64) {
    return false;
  }

  // Check hex format: only [0-9a-fA-F] allowed
  return /^[0-9a-fA-F]{64}$/.test(sid);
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
  try {
    const decoded = decodeURIComponent(value);
    return isValidSidFormat(decoded) ? decoded : null;
  } catch {
    return isValidSidFormat(value) ? value : null;
  }
}

/**
 * Unified authentication middleware for Socket.IO
 * Combines session verification and user validation in a single pass
 */
async function socketAuthMiddleware(req: AuthenticatedRequest, res: any, next: any) {
  try {
    const sid = extractSid(req);
    if (!sid) {
      // Log potential attack attempts without revealing details
      const cookieHeader = req.headers?.cookie || '';
      const hasMalformedSid = cookieHeader.includes(`${COOKIE_NAMES.SID}=`) && !cookieHeader.includes(`${COOKIE_NAMES.SID}=null`) && !cookieHeader.includes(`${COOKIE_NAMES.SID}=undefined`);

      if (hasMalformedSid) {
        logger.warn("[Socket Auth] Potential session fixation attempt - malformed session ID detected", {
          socketId: req?.socket?.id,
          userAgent: req.headers?.['user-agent'],
        });
      } else {
        logger.debug("[Socket Auth] No session cookie provided");
      }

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
      return next(new Error("User account is not active"));
    }

    if (user.status !== "active") {
      logger.warn(`[Socket Auth] User not active: ${user.id} (${user.status})`);
      return next(new Error("User account is not active"));
    }

    // Single-session enforced server-side; if session exists, accept

    try {
      await touchSession(String(session.sid), user.role);
      logger.debug(`[Socket Auth] Session activity updated: ${session.sid}`);
    } catch (error: any) {
      // Log but don't fail - session is still valid
      logger.warn("[Socket Auth] Failed to refresh session activity", {
        userId: user.id,
        sid: session.sid,
        error: error?.message,
      });
    }

    // Attach user data to request for later use
    req.userId = user.id;
    req.user = createUserContext(user);
    req.sessionCreatedAt = session.createdAt;

    logger.debug(`[Socket Auth] Authentication successful for ${user.username} (${user.id})`);
    next();
  } catch (error: any) {
    logger.error("[Socket Auth] Authentication error:", {
      error: error.message,
      errorType: error.name,
    });

    // Handle session errors properly
    const isExpired =
      error.type === "EXPIRED" ||
      error.message?.includes("expired");
    const errorMessage = isExpired ? "Session expired" : "Authentication failed";

    return next(new Error(errorMessage));
  }
}

/**
 * Setup authentication middleware using Socket.IO best practices
 * Uses io.engine.use() with onlyForHandshake pattern
 */
export function setupSocketAuthentication(io: any) {
  logger.info("[Socket.IO] Setting up authentication middleware");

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
      socket.handshake.sessionCreatedAt = req.sessionCreatedAt;
      socket.user = req.user;
      socket.userId = req.userId;
      socket._sessionCreatedAt = req.sessionCreatedAt;

      logger.debug(
        `[Socket Auth] Socket authenticated for user ${req.user.username} (${socket.id})`,
      );
      next();
    } catch (error) {
      logger.error("[Socket Auth] Socket middleware error:", error);
      next(new Error("Authentication failed"));
    }
  });

  logger.info("[Socket.IO] Authentication middleware configured");
}

export { onlyForHandshake, extractSid, isValidSidFormat };
