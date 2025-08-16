import { verifyAccessToken } from "../utils/jwt.js";
import { User } from "../models/index.js";
import logger from "../config/logger.js";

/**
 * Authentication middleware - verifies JWT token
 */
export const authenticate = async (req, res, next) => {
  try {
    // Get token from Authorization header
    const authHeader = req.headers.authorization;

    logger.info(
      `[Auth Debug] Authentication attempt for ${req.method} ${req.originalUrl}`,
      {
        hasAuthHeader: !!authHeader,
        authHeaderType: authHeader ? authHeader.substring(0, 10) : "none",
        userAgent: req.headers["user-agent"],
      }
    );

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      logger.warn("[Auth Debug] No valid authorization header found", {
        authHeader: authHeader
          ? authHeader.substring(0, 20) + "..."
          : "missing",
        headers: Object.keys(req.headers),
      });
      return res.status(401).json({
        success: false,
        message: "No token provided",
      });
    }

    const token = authHeader.substring(7); // Remove 'Bearer ' prefix
    logger.info("[Auth Debug] Token extracted", {
      tokenLength: token.length,
      tokenPrefix: token.substring(0, 10) + "...",
    });

    try {
      // Verify token
      const decoded = verifyAccessToken(token);
      logger.info("[Auth Debug] Token verified successfully", {
        userId: decoded.userId,
        exp: decoded.exp,
        currentTime: Math.floor(Date.now() / 1000),
      });

      // Get user from database
      const user = await User.findByPk(decoded.userId);

      if (!user) {
        logger.warn("[Auth Debug] User not found in database", {
          userId: decoded.userId,
        });
        return res.status(401).json({
          success: false,
          message: "User not found",
        });
      }

      if (user.status !== "active") {
        logger.warn("[Auth Debug] User account is not active", {
          userId: decoded.userId,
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

      // Attach user to request object (without password)
      req.user = user.toJSON();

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
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      req.user = null;
      return next();
    }

    const token = authHeader.substring(7);

    try {
      const decoded = verifyAccessToken(token);
      const user = await User.findByPk(decoded.userId);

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
