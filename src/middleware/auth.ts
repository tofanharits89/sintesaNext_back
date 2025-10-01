import { Request, Response, NextFunction } from "express";
import {
  verifyAccessToken,
  verifyRefreshToken,
  generateAccessToken,
  generateRefreshToken,
  JWTError,
} from "../utils/jwt.js";
import crypto from "crypto";
import { User } from "../models/index.js";
import { SessionService } from "../services/sessionService.js";
import logger from "../config/logger.js";
import { SessionTimeoutManager } from "../config/sessionConfig.js";
import { extractHttpToken } from "../utils/tokenExtractor.js";
import { AuthenticationError } from "../utils/standardErrors.js";
import { createControllerError } from "./errorHandler.js";
import { generateDeviceFingerprint, validateDeviceFingerprint, sanitizeDeviceInfoForLogging } from "../utils/deviceFingerprint.js";

// Extend Express Request interface to include user and session
declare global {
  namespace Express {
    interface Request {
      user?: any;
      // Do not override express-session's req.session type; store custom session info separately
      authSession?: { id: string; lastActivity: Date };
    }
  }
}

/**
 * Authentication middleware - verifies JWT token
 */
export const authenticate = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  // CRITICAL: Force no-cache on ALL authenticated endpoints
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  
  logger.info(`[AUTH MIDDLEWARE ENTRY] ${req.method} ${req.path} - Starting authentication`);
  try {
    // Debug logging for test environment
    if (process.env.NODE_ENV === "test") {
      console.log(`[AUTH DEBUG] ${req.method} ${req.originalUrl} - Auth middleware called`);
      console.log(`[AUTH DEBUG] Headers:`, Object.keys(req.headers));
      console.log(`[AUTH DEBUG] Has Authorization header:`, !!req.headers.authorization);
    }

    const extracted = extractHttpToken(req);
    let token = extracted.token;

    // If both header and cookie tokens are present and differ, prefer cookie token to avoid stale Authorization header
    try {
      const headerAuth = req.headers?.authorization as string | undefined;
      const cookieToken = (req as any)?.cookies?.accessToken || (req as any)?.cookies?.access_token || (req as any)?.cookies?.authToken || (req as any)?.cookies?.auth_token || (req as any)?.cookies?.token;
      if (headerAuth && typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ') && cookieToken) {
        const headerToken = headerAuth.substring(7);
        if (headerToken !== cookieToken) {
          logger.info('[Auth Debug] Token conflict detected: header vs cookie. Preferring cookie token.');
          token = cookieToken;
        }
      }
    } catch {}

    logger.debug(`[Auth Debug] Authentication attempt for ${req.method} ${req.originalUrl}`, {
      hasToken: !!token,
      tokenSource: extracted.source,
      userAgent: req.headers["user-agent"],
    });

    if (!token) {
      logger.warn("[Auth Debug] No token found in header or cookies");
      return next(new AuthenticationError("No token provided"));
    }
    logger.debug("[Auth Debug] Token extracted");

    // Early bypass check: if logout has recently occurred for this token/user, deny immediately
    try {
      const tokenHashEarly = crypto.createHash("sha256").update(token).digest("hex");
      // Expose token hash for downstream controllers (e.g., /auth/me strict checks)
      (req as any).tokenHash = tokenHashEarly;
      let decodedUserIdEarly: string | undefined;
      try {
        const parts = token.split(".");
        if (parts.length === 3) {
          const payloadJson = Buffer.from(parts[1], "base64").toString("utf8");
          const obj: any = JSON.parse(payloadJson);
          decodedUserIdEarly = obj?.userId || obj?.id;
        }
      } catch {}
      const tokenBypassEarly = !!SessionService.shouldBypassCacheForUser(undefined as any, tokenHashEarly);
      const userBypassEarly = decodedUserIdEarly ? !!SessionService.shouldBypassCacheForUser(decodedUserIdEarly as any, undefined as any) : false;
      if (tokenBypassEarly || userBypassEarly) {
        logger.debug("[Auth Debug] Denying due to active logout bypass (early check)", { decodedUserIdEarly });
        return next(new AuthenticationError("Invalid or expired session"));
      }
    } catch {}

    // In tests, accept JWT-only without requiring a stored session for simpler integration testing
    // IMPORTANT: Only enabled when AUTH_TEST_MODE=true to avoid leaking into dev environments
    if (process.env.NODE_ENV === "test" && (process.env.AUTH_TEST_MODE || "false").toLowerCase() === "true") {
      try {
        const { payload } = await verifyAccessToken(token);
        const user = await User.findByPk(payload.userId);
        if (!user || user.status !== "active") {
          return next(new AuthenticationError("User not found or disabled"));
        }
        
        // In test mode, skip device fingerprint validation but log it
        const testDevice = generateDeviceFingerprint(req);
        logger.debug(`[Test Auth] Device fingerprint: ${testDevice.fingerprint}`);
        
        req.user = typeof user.toJSON === "function" ? user.toJSON() : user;
        req.authSession = { id: "test-session", lastActivity: new Date() };
        // Backward-compat: some tests expect req.session to exist
        (req as any).session = { id: "test-session" };
        return next();
      } catch (e: any) {

        // Handle specific JWT errors properly
        if (e instanceof JWTError) {
          if (e.type === 'EXPIRED') {
            return next(new AuthenticationError("Token has expired"));
          }
          if (e.type === 'INVALID' || e.type === 'MALFORMED' || e.type === 'MISSING_TOKEN') {
            // Harmonize error message in tests
            return next(new AuthenticationError("Invalid or expired token"));
          }
        }
        // Handle native JWT library errors as fallback
        if (e.name === 'TokenExpiredError') {
          return next(new AuthenticationError("Token has expired"));
        }
        if (e.name === 'JsonWebTokenError') {
          // Harmonize error message in tests
          return next(new AuthenticationError("Invalid or expired token"));
        }
        return next(new AuthenticationError("Invalid or expired token"));
      }
    }

    try {
      const deviceInfo = generateDeviceFingerprint(req);
      // Fast JWT verification first (no DB call)
      let payload: any;
      try {
        const validation = await verifyAccessToken(token);
        payload = validation.payload;
      } catch (err: any) {
        // Handle token expiration with background refresh
        const isExpired = err?.type === "EXPIRED" || err?.name === "TokenExpiredError";
        if (isExpired) {
          // Guard against re-login race after logout by honoring cache-bypass flags
          let shouldBypassRefresh = false;
          let decodedUserId: string | undefined;
          try {
            const accessTokenHash = crypto.createHash("sha256").update(token).digest("hex");
            // If logout has set a bypass for this token/user, skip any background refresh
            // Try to decode JWT payload without verifying to get userId
            try {
              const parts = token.split(".");
              if (parts.length === 3) {
                const payloadJson = Buffer.from(parts[1], "base64").toString("utf8");
                const payloadObj: any = JSON.parse(payloadJson);
                decodedUserId = payloadObj?.userId || payloadObj?.id;
              }
            } catch {}

            const tokenBypass = !!SessionService.shouldBypassCacheForUser(undefined as any, accessTokenHash);
            const userBypass = decodedUserId ? !!SessionService.shouldBypassCacheForUser(decodedUserId as any, undefined as any) : false;
            shouldBypassRefresh = tokenBypass || userBypass;
          } catch {}

          // Also avoid background refresh on explicit logout path
          const isLogoutRoute = typeof req.originalUrl === "string" && req.originalUrl.includes("/auth/logout");

          const refreshToken = req.cookies?.refreshToken;
          if (!shouldBypassRefresh && !isLogoutRoute && refreshToken) {
            // Schedule background refresh but don't block current request
            setImmediate(() => {
              backgroundTokenRefresh(refreshToken, res, req)
                .catch(error => logger.warn(`Background token refresh failed: ${error.message}`));
            });
          } else {
            if (shouldBypassRefresh) {
              logger.debug("[Auth Debug] Skipping background refresh due to logout bypass flag", { decodedUserId });
            }
            if (isLogoutRoute) {
              logger.debug("[Auth Debug] Skipping background refresh on logout route");
            }
          }
          return next(new AuthenticationError("Token has expired"));
        } else {
          throw err;
        }
      }

      // Get session with caching only after JWT is valid
      logger.info(`[AUTH MIDDLEWARE] Calling SessionService.getSessionByToken for ${req.method} ${req.path}`);
      const session = await SessionService.getSessionByToken(token, { deviceFingerprint: deviceInfo.fingerprint });
      logger.info(`[AUTH MIDDLEWARE] SessionService returned:`, {
        hasSession: !!session,
        sessionId: session?.id,
        isActive: session?.is_active,
        userId: session?.user?.id
      });

      if (!session || !session.is_active) {
        logger.warn(`[AUTH MIDDLEWARE REJECT] Session validation failed: session=${!!session}, is_active=${session?.is_active}`);
        logger.warn(`[AUTH MIDDLEWARE REJECT] Calling next() with AuthenticationError - should result in 401`);
        const authError = new AuthenticationError("Invalid or expired session");
        logger.warn(`[AUTH MIDDLEWARE REJECT] Error created:`, { 
          name: authError.name, 
          message: authError.message, 
          statusCode: (authError as any).statusCode 
        });
        return next(authError);
      }
      
      logger.info(`[AUTH MIDDLEWARE ACCEPT] Session ${session.id} is valid, proceeding to next()`);

      // Check absolute session timeout (enterprise security)
      if (session.created_at && SessionTimeoutManager.hasExceededAbsoluteTimeout(session.created_at)) {
        logger.warn("[Auth Debug] Session exceeded absolute timeout", {
          sessionId: session.id,
          createdAt: session.created_at,
          maxAge: "24 hours"
        });
        await SessionService.deactivateSession(session.id);
        return next(new AuthenticationError("Session expired due to absolute timeout"));
      }

      // Check inactivity timeout
      if (session.last_activity && SessionTimeoutManager.isSessionInactive(session.last_activity)) {
        logger.warn("[Auth Debug] Session inactive for too long", {
          sessionId: session.id,
          lastActivity: session.last_activity,
          maxInactivity: "2 hours"
        });
        await SessionService.deactivateSession(session.id);
        return next(new AuthenticationError("Session expired due to inactivity"));
      }

      // Validate device fingerprint to prevent cross-device session sharing
      const enforceFp = ((process.env.FPR_ENFORCE || 'true') as string).toLowerCase() !== 'false';
      if (enforceFp && session.device_fingerprint) {
        const validation = validateDeviceFingerprint(
          deviceInfo,
          session.device_fingerprint,
          session.id
        );
        
        if (!validation.valid) {
          logger.warn("[Auth Debug] Device fingerprint validation failed - potential session hijacking", {
            sessionId: session.id,
            reason: validation.reason,
            device: sanitizeDeviceInfoForLogging(deviceInfo)
          });
          
          // Deactivate compromised session immediately
          await SessionService.deactivateSession(session.id);
          return next(new AuthenticationError("Session security violation detected"));
        }
      } else if (!enforceFp && session.device_fingerprint) {
        logger.debug("[Auth Debug] Fingerprint enforcement disabled; skipping strict validation", {
          sessionId: session.id
        });
      }

      // Use JWT payload data to avoid additional DB lookup
      // Handle both Sequelize model and plain cached object
      let user = session.user;
      
      // If user not in session (cached object issue), fetch from JWT payload
      if (!user || !user.id) {
        logger.debug("[Auth Debug] User not in session object, fetching from database using JWT payload");
        user = await User.findByPk(payload.userId);
        if (!user) {
          logger.warn("[Auth Debug] User not found in database");
          return next(new AuthenticationError("User not found"));
        }
      }
      
      if (user.status !== "active") {
        return next(new AuthenticationError("User account is disabled"));
      }

      // Attach user to request object
      req.user = typeof user.toJSON === "function" ? user.toJSON() : user;
      req.authSession = { id: session.id, lastActivity: session.last_activity };

      next();
    } catch (error: any) {
      logger.error(`[Auth Debug] Token verification failed: ${error.message}`, {
        errorName: error.name,
        errorMessage: error.message,
      });
      if (error instanceof AuthenticationError) {
        return next(error);
      }
      return next(new AuthenticationError("Invalid or expired token"));
    }
  } catch (error: any) {
    logger.error(`[Auth Debug] Authentication middleware error: ${error.message}`, {
      stack: error.stack,
    });
    if (error instanceof AuthenticationError) {
      return next(error);
    }
    return next(error);
  }
};

/**
 * Optional authentication middleware - doesn't fail if no token
 */
/**
 * Background token refresh to avoid blocking requests
 */
const backgroundTokenRefresh = async (refreshToken: string, res: Response, req?: Request): Promise<void> => {
  try {
    const decodedRefresh = await verifyRefreshToken(refreshToken);
    const deviceInfo = req ? generateDeviceFingerprint(req) : undefined;
    const refreshSession = await SessionService.getSessionByRefreshToken(refreshToken, {
      deviceFingerprint: deviceInfo?.fingerprint
    });
    
    if (!refreshSession) return;
    
    // Validate device fingerprint for refresh token to prevent cross-device refresh
    const enforceFp = ((process.env.FPR_ENFORCE || 'true') as string).toLowerCase() !== 'false';
    if (enforceFp && refreshSession.device_fingerprint && req) {
      const currentDevice = deviceInfo ?? generateDeviceFingerprint(req);
      const validation = validateDeviceFingerprint(
        currentDevice,
        refreshSession.device_fingerprint,
        refreshSession.id
      );
      
      if (!validation.valid) {
        logger.warn("Background refresh blocked: device fingerprint validation failed", {
          sessionId: refreshSession.id,
          reason: validation.reason,
          device: sanitizeDeviceInfoForLogging(currentDevice)
        });
        // Deactivate compromised session
        await SessionService.deactivateSession(refreshSession.id);
        return;
      }
    } else if (!enforceFp && refreshSession.device_fingerprint && req) {
      logger.debug("[Auth Debug] Fingerprint enforcement disabled during background refresh; skipping strict validation", {
        sessionId: refreshSession.id
      });
    }
    
    const userForRefresh = await User.findByPk(decodedRefresh.userId);
    if (!userForRefresh || userForRefresh.status !== "active") return;
    
    // Use current device fingerprint for new tokens
    const currentFp = (deviceInfo ?? (req ? generateDeviceFingerprint(req) : undefined))?.fingerprint || decodedRefresh?.payload?.fingerprint;
    
    const tokenPayload = {
      id: userForRefresh.id,
      userId: userForRefresh.id,
      username: userForRefresh.username,
      role: userForRefresh.role,
      fingerprint: currentFp,
    };
    
    const [newAccess, newRefresh] = await Promise.all([
      generateAccessToken(tokenPayload),
      generateRefreshToken(tokenPayload),
    ]);
    
    await SessionService.updateSession(refreshSession.id, {
      token_hash: crypto.createHash("sha256").update(newAccess.token).digest("hex"),
      refresh_token_hash: crypto.createHash("sha256").update(newRefresh.token).digest("hex"),
      device_fingerprint: currentFp, // Update device fingerprint
      last_activity: new Date(),
      expires_at: new Date(Date.now() + 8 * 60 * 60 * 1000),
    });
    
    const isProduction = process.env.NODE_ENV === "production";
    res.cookie("accessToken", newAccess.token, {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? "strict" : "lax",
      maxAge: 8 * 60 * 60 * 1000,
      path: "/",
    });
    res.cookie("refreshToken", newRefresh.token, {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? "strict" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/",
    });
    
    logger.info("Background token refresh completed");
  } catch (error: any) {
    logger.warn(`Background token refresh failed: ${error.message}`);
  }
};

export const optionalAuthenticate = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const extracted = extractHttpToken(req);
    const token = extracted.token;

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
  } catch (error: any) {
    logger.error(`Optional authentication middleware error: ${error.message}`);
    req.user = null;
    next();
  }
};

/**
 * Logout authentication middleware - tries to get full session info but doesn't fail
 * This is specifically for logout endpoints that need session info for proper cleanup
 */
export const logoutAuthenticate = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const extracted = extractHttpToken(req);
    let token = extracted.token;

    if (!token) {
      req.user = undefined;
      req.authSession = undefined;
      return next();
    }

    try {
      // Store token hash for logout cache invalidation
      const crypto = await import("crypto");
      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
      (req as any).tokenHash = tokenHash;

      const deviceInfo = generateDeviceFingerprint(req);
      // Try to get session with full authentication flow
      const session = await SessionService.getSessionByToken(token, {
        deviceFingerprint: deviceInfo.fingerprint,
      });

      if (session) {
        // Verify JWT token structure
        try {
          const { payload } = await verifyAccessToken(token);
          const user = session.user;

          if (user && user.status === "active") {
            req.user = typeof user.toJSON === "function" ? user.toJSON() : user;
            req.authSession = { id: session.id, lastActivity: session.last_activity };
            logger.debug(`[Logout Auth] Session found for logout: ${session.id}`);
          } else {
            req.user = undefined;
            req.authSession = undefined;
          }
        } catch (jwtError) {
          // JWT invalid but session exists - still try to clean up session
          req.user = undefined;
          req.authSession = { id: session.id, lastActivity: session.last_activity };
          logger.debug(`[Logout Auth] JWT invalid but session found: ${session.id}`);
        }
      } else {
        req.user = undefined;
        req.authSession = undefined;
      }
    } catch (error: any) {
      logger.debug(`[Logout Auth] Session lookup failed: ${error.message}`);
      req.user = undefined;
      req.authSession = undefined;
    }

    next();
  } catch (error: any) {
    logger.error(`[Logout Auth] Logout authentication middleware error: ${error.message}`);
    req.user = undefined;
    req.authSession = undefined;
    next();
  }
};
