/**
 * Simplified Socket.IO Authentication Middleware
 *
 * Following Socket.IO best practices using io.engine.use() with onlyForHandshake pattern
 * Separates concerns: JWT validation here, session/user validation moved to appropriate places
 */

import logger from "../../config/logger.js";
import { verifyAccessToken } from "../../utils/jwt.js";
import { User } from "../../models/index.js";

type AuthenticatedRequest = any & {
  user?: any;
  userId?: string;
};

/**
 * Helper function to apply middleware only during handshake
 * Follows Socket.IO documentation pattern
 */
function onlyForHandshake(middleware: (req: any, res: any, next: any) => void) {
  return (req: any, res: any, next: any) => {
    const isHandshake = req._query.sid === undefined;
    if (isHandshake) {
      middleware(req, res, next);
    } else {
      next();
    }
  };
}

/**
 * Extract authentication token from request
 * Checks Authorization header, auth object, and cookies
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
    const cookies = cookieHeader.split(';').reduce((acc: any, cookie: string) => {
      const [key, value] = cookie.trim().split('=');
      if (key && value) {
        acc[key] = decodeURIComponent(value);
      }
      return acc;
    }, {});

    // Try multiple cookie names
    const token = cookies.accessToken || cookies.access_token || cookies.authToken || cookies.auth_token || cookies.token;
    if (token) {
      logger.debug('[Socket Auth] Token extracted from cookie');
      return token;
    }
  }

  return null;
}

/**
 * JWT verification middleware
 * Only validates JWT token, doesn't handle sessions or user status
 */
async function verifyJWTMiddleware(req: AuthenticatedRequest, res: any, next: any) {
  try {
    const token = extractAuthToken(req);
    if (!token) {
      logger.warn("[Socket Auth] No authentication token provided");
      if (res && typeof res.writeHead === 'function') {
        return res.writeHead(401).end("Token autentikasi diperlukan");
      }
      return next(new Error("Token autentikasi diperlukan"));
    }

    // Verify JWT token
    const verification = await verifyAccessToken(token);

    if (!verification?.payload?.userId) {
      logger.warn("[Socket Auth] Invalid token payload");
      if (res && typeof res.writeHead === 'function') {
        return res.writeHead(401).end("Token autentikasi tidak valid");
      }
      return next(new Error("Token autentikasi tidak valid"));
    }

    // Attach user info to request for later middleware
    req.userId = verification.payload.userId;
    req.user = verification.payload.user;

    logger.debug(`[Socket Auth] JWT verification successful for user ${verification.payload.userId}`);
    next();
  } catch (error: any) {
    logger.warn("[Socket Auth] JWT verification failed", {
      error: error.message,
      errorType: error.name,
      errorTypeFromError: error.type,
    });

    // Handle JWT errors properly
    const isExpired = error.type === 'EXPIRED' || error.message?.includes('expired') || error.name === 'TokenExpiredError';
    const isInvalidSignature = error.message?.includes('signature') || error.name === 'JsonWebTokenError';
    
    let errorMessage = "Token autentikasi tidak valid";
    if (isExpired) {
      errorMessage = "Token kedaluwarsa";
    } else if (isInvalidSignature) {
      errorMessage = "Tanda tangan token tidak valid";
    }

    if (res && typeof res.writeHead === 'function') {
      try {
        return res.writeHead(401).end(errorMessage);
      } catch (resError: any) {
        logger.error("[Socket Auth] Failed to send error response:", resError);
      }
    }
    
    return next(new Error(errorMessage));
  }
}

/**
 * User validation middleware
 * Checks if user exists and is active
 * Separated from JWT validation for better separation of concerns
 */
async function validateUserMiddleware(req: AuthenticatedRequest, res: any, next: any) {
  try {
    if (!req.userId) {
      if (res && typeof res.writeHead === 'function') {
        return res.writeHead(401).end("User ID required");
      }
      return next(new Error("User ID required"));
    }

    const user = await User.findByPk(req.userId);
    if (!user) {
      logger.warn(`[Socket Auth] User not found: ${req.userId}`);
      if (res && typeof res.writeHead === 'function') {
        return res.writeHead(401).end("User not found");
      }
      return next(new Error("User not found"));
    }

    if (user.status !== "active") {
      logger.warn(`[Socket Auth] User not active: ${req.userId} (${user.status})`);
      if (res && typeof res.writeHead === 'function') {
        return res.writeHead(401).end("User account is not active");
      }
      return next(new Error("User account is not active"));
    }

    // Update request user with full user data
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

    logger.debug(`[Socket Auth] User validation successful for ${user.username} (${req.userId})`);
    next();
  } catch (error) {
    logger.error("[Socket Auth] User validation error:", error);
    if (res && typeof res.writeHead === 'function') {
      try {
        return res.writeHead(500).end("Internal server error");
      } catch (resError: any) {
        logger.error("[Socket Auth] Failed to send error response:", resError);
      }
    }
    return next(new Error("Internal server error"));
  }
}

/**
 * Setup authentication middleware using Socket.IO best practices
 * Uses io.engine.use() with onlyForHandshake pattern
 */
export function setupAuthenticationMiddleware(io: any) {
  logger.info("Setting up simplified Socket.IO authentication middleware");

  // Apply JWT verification only during handshake
  io.engine.use(onlyForHandshake(verifyJWTMiddleware));

  // Apply user validation only during handshake
  io.engine.use(onlyForHandshake(validateUserMiddleware));

  logger.info("Socket.IO authentication middleware configured successfully");
}

/**
 * Legacy middleware for backward compatibility
 * This maintains the same interface as the original _setupAuthenticationMiddleware
 * but uses the simplified approach underneath
 */
export function setupLegacyAuthenticationMiddleware(io: any, connectionManager: any) {
  logger.info("Setting up legacy-compatible authentication middleware");

  // Use the new engine-based authentication with custom handler to transfer data
  io.engine.use(onlyForHandshake(async (req: AuthenticatedRequest, res: any, next: any) => {
    try {
      const token = extractAuthToken(req);
      if (!token) {
        logger.warn("[Socket Auth] No authentication token provided");
        if (res && typeof res.writeHead === 'function') {
          return res.writeHead(401).end("Authentication token required");
        }
        return next(new Error("Authentication token required"));
      }

      // Verify JWT token
      const verification = await verifyAccessToken(token);

      if (!verification?.payload?.userId) {
        logger.warn("[Socket Auth] Invalid token payload");
        if (res && typeof res.writeHead === 'function') {
          return res.writeHead(401).end("Invalid authentication token");
        }
        return next(new Error("Invalid authentication token"));
      }

      // Get user from database
      const user = await User.findByPk(verification.payload.userId);
      if (!user) {
        logger.warn(`[Socket Auth] User not found: ${verification.payload.userId}`);
        if (res && typeof res.writeHead === 'function') {
          return res.writeHead(401).end("User not found");
        }
        return next(new Error("User not found"));
      }

      if (user.status !== "active") {
        logger.warn(`[Socket Auth] User not active: ${verification.payload.userId} (${user.status})`);
        if (res && typeof res.writeHead === 'function') {
          return res.writeHead(401).end("User account is not active");
        }
        return next(new Error("User account is not active"));
      }

      // Attach to request for engine middleware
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

      logger.debug(`[Socket Auth] Engine middleware authenticated user ${user.username} (${user.id})`);
      next();
    } catch (error: any) {
      logger.error("[Socket Auth] Engine middleware error:", error);
      
      // Handle JWT errors properly
      const isExpired = error.type === 'EXPIRED' || error.message?.includes('expired') || error.name === 'TokenExpiredError';
      const errorMessage = isExpired ? "Token expired" : "Authentication failed";
      
      // Safely send response if res is available
      if (res && typeof res.writeHead === 'function') {
        try {
          return res.writeHead(401).end(errorMessage);
        } catch (resError: any) {
          logger.error("[Socket Auth] Failed to send error response:", resError);
        }
      }
      
      // Fallback to next() with error
      return next(new Error(errorMessage));
    }
  }));

  // Set up socket middleware to transfer user data from request to socket
  io.use(async (socket: any, next: any) => {
    try {
      // Transfer user data from engine request to socket handshake
      // The engine middleware has already validated and attached user data to req
      const req = socket.request as AuthenticatedRequest;
      
      if (!req.userId || !req.user) {
        logger.warn("[Socket Auth] Missing user data in request", {
          hasUserId: !!req.userId,
          hasUser: !!req.user,
          socketId: socket.id
        });
        return next(new Error("Authentication failed - missing user data"));
      }

      // Attach to socket handshake for access in connection handler
      socket.handshake.userId = req.userId;
      socket.handshake.user = req.user;

      // Attach to socket directly (maintains existing interface)
      socket.user = req.user;
      socket.userId = req.userId;

      logger.debug(`[Socket Auth] Socket authenticated for user ${req.user.username} (${socket.id})`);
      next();
    } catch (error) {
      logger.error("[Socket Auth] Socket middleware error:", error);
      next(new Error("Authentication failed"));
    }
  });

  logger.info("Legacy-compatible authentication middleware configured");
}