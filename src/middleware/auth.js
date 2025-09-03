import { verifyAccessToken } from "../utils/jwt-optimized.js";
import { User } from "../models/index.js";
import { SessionService } from "../services/sessionService.js";
import logger from "../config/logger.js";

/**
 * Extract token from request (Authorization header or cookies)
 */
const extractToken = (req) => {
  // Try Authorization header first
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.substring(7);
  }

  // Fallback to cookies
  return req.cookies?.accessToken || null;
};

/**
 * Authentication middleware - verifies JWT token
 */
export const authenticate = async (req, res, next) => {
  try {
    const token = extractToken(req);

    logger.debug(
      `[Auth Debug] Authentication attempt for ${req.method} ${req.originalUrl}`,
      {
        hasToken: !!token,
        tokenSource: req.headers.authorization ? "header" : "cookie",
        userAgent: req.headers["user-agent"],
      }
    );

    if (!token) {
      logger.warn("[Auth Debug] No token found in header or cookies");
      return res.status(401).json({
        success: false,
        message: "No token provided",
      });
    }
    logger.debug("[Auth Debug] Token extracted", {
      tokenLength: token.length,
      tokenPrefix: token.substring(0, 10) + "...",
    });

    try {
      // Verify token and get session with caching
      const session = await SessionService.getSessionByToken(token);

      if (!session) {
        logger.warn("[Auth Debug] Session not found or expired", {
          tokenPrefix: token.substring(0, 10) + "...",
        });
        return res.status(401).json({
          success: false,
          message: "Invalid or expired session",
        });
      }

      // Verify JWT token structure
      const { payload } = await verifyAccessToken(token);
      logger.debug("[Auth Debug] Token and session verified successfully", {
        userId: payload.userId,
        sessionId: session.id,
        exp: payload.exp,
        currentTime: Math.floor(Date.now() / 1000),
      });

      // Get user from session (already included via SessionService)
      const user = session.user;

      if (!user) {
        logger.warn("[Auth Debug] User not found in session", {
          sessionId: session.id,
        });
        return res.status(401).json({
          success: false,
          message: "User not found",
        });
      }

      if (user.status !== "active") {
        logger.warn("[Auth Debug] User account is not active", {
          userId: user.id,
          status: user.status,
        });
        return res.status(401).json({
          success: false,
          message: "User account is disabled",
        });
      }

      logger.info("[Auth Debug] Authentication successful", {
        userId: user.id,
        username: user.username,
      });

      // Attach user to request object (without password) and session info
      req.user = typeof user.toJSON === "function" ? user.toJSON() : user;
      req.session = { id: session.id, lastActivity: session.last_activity };

      next();
    } catch (error) {
      logger.error(`[Auth Debug] Token verification failed: ${error.message}`, {
        tokenLength: token?.length,
        tokenPrefix: token?.substring(0, 10) + "...",
        errorName: error.name,
        errorMessage: error.message,
      });
      return res.status(401).json({
        success: false,
        message: "Invalid or expired token",
      });
    }
  } catch (error) {
    logger.error(
      `[Auth Debug] Authentication middleware error: ${error.message}`,
      {
        stack: error.stack,
      }
    );
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

/**
 * Optional authentication middleware - doesn't fail if no token
 */
export const optionalAuthenticate = async (req, res, next) => {
  try {
    const token = extractToken(req);

    if (!token) {
      req.user = null;
      return next();
    }

    try {
      const { payload } = await verifyAccessToken(token);
      const user = await User.findByPk(payload.userId);

      if (user && user.status === "active") {
        req.user = user.toJSON();
      } else {
        req.user = null;
      }
    } catch (error) {
      req.user = null;
    }

    next();
  } catch (error) {
    logger.error(`Optional authentication middleware error: ${error.message}`);
    req.user = null;
    next();
  }
};
