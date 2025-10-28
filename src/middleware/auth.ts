/**
 * Authentication Middleware - Refactored
 * Integrates modular auth components with centralized configuration
 * Maintains backward compatibility while simplifying complexity
 *
 * This file composes the following modules:
 * - TokenValidator: JWT verification
 * - SessionManager: Session handling
 * - CSRFHandler: CSRF protection
 * - CacheValidator: Cache fallback logic
 */

import { Request, Response, NextFunction } from "express";
import {
  verifyAccessToken,
  extractToken,
  JWTError,
  verifyRefreshToken,
  generateTokens,
} from "../utils/jwt.js";
import { hashToken } from "../utils/tokenHash.js";
import { AuthenticationError } from "../utils/standardErrors.js";
import logger from "../config/logger.js";
import { config } from "../config/index.js";
import { CookieManager, COOKIE_NAMES } from "../config/cookies.js";

// Import modular auth components
import {
  validateAndExtractToken,
  optionalTokenValidation,
  mapUserForRequest,
  AUTO_REFRESH_THRESHOLD_SECONDS,
} from "./auth/tokenValidator.js";

import {
  SessionManager,
} from "./auth/SessionManager.js";

import {
  CSRFHandler,
  resetCsrfForRotatedSession,
  generateCSRFToken,
  clearCSRFForSession,
} from "./auth/CSRFHandler.js";

// Express Request augmentation moved to src/types/express/index.d.ts

/**
 * Main authentication middleware - composed from modular components
 */
export const authenticate = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  // Force no-cache on authenticated endpoints
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");

  try {
    // Debug logging with centralized config
    if (config.app.env === "development") {
      logger.debug("[Auth] Token extraction:", {
        hasAuthHeader: !!req.headers?.authorization,
        hasCookie: !!req.cookies?.access_token,
        cookieKeys: Object.keys(req.cookies || {}),
        path: req.path,
        method: req.method
      });
    }

    // Validate and extract token
    const { token, tokenHash, payload, user } = await validateAndExtractToken(req);

    logger.info(`[AUTH] Starting authentication - Path: ${req.path}, Method: ${req.method}, User: ${user?.id}, TokenHash: ${tokenHash?.slice(0, 12)}...`);

    // Attach to request
    (req as any).tokenHash = tokenHash;
    req.user = mapUserForRequest(user);

    logger.info(`[AUTH] Token extracted and validated - User: ${user?.id}, Username: ${user?.username}, Role: ${user?.role}`);

    // Run session management
    await SessionManager(req, res, async () => {
      logger.info(`[AUTH] ✅ SessionManager validated for user: ${user?.id}`);

      // This runs after session validation completes
      const updatedTokenHash = await maybeRefreshTokensIfNeeded(req, res, user, payload, tokenHash);

      logger.info(`[AUTH] Token refresh check complete - Updated: ${updatedTokenHash !== tokenHash}`);

      // Update token hash if it changed
      (req as any).tokenHash = updatedTokenHash;

      // Generate CSRF token for the session
      await generateCSRFToken(req, res, updatedTokenHash);

      logger.info(`[AUTH] ✅ Authentication complete - Allowing request to proceed: ${req.path}`);
      next();
    });
  } catch (error: any) {
    logger.error(`[AUTH] ❌ Authentication failed - Path: ${req.path}, Error: ${error.message}`, error.stack);
    if (error instanceof AuthenticationError || error instanceof JWTError) {
      return next(error);
    }
    logger.error("Authentication middleware error:", error);
    return next(new AuthenticationError("Authentication failed"));
  }
};

/**
 * Optional authentication middleware - unchanged for compatibility
 */
export const optionalAuthenticate = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const result = await optionalTokenValidation(req);

    if (result) {
      (req as any).tokenHash = result.tokenHash;
      req.user = mapUserForRequest(result.user);

      // Run session management
      await SessionManager(req, res, next);
    } else {
      req.user = null;
      next();
    }
  } catch (error: any) {
    logger.error("Optional authentication error:", error);
    req.user = null;
    next();
  }
};

/**
 * Logout authentication middleware - unchanged for compatibility
 */
export const logoutAuthenticate = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const token = extractToken(req);

    if (token) {
      try {
        const tokenHash = hashToken(token);
        (req as any).tokenHash = tokenHash;

        const { payload } = await verifyAccessToken(token);
        const user = await import("../models/index.js").then(({ User }) => User.findByPk(payload.userId));

        if (user && user.status === "active") {
          req.user = mapUserForRequest(user);

          // Clean up session cache
          const { cleanupSessionCache } = await import("./auth/CacheValidator.js");
          await cleanupSessionCache(user.id, tokenHash);
        }
      } catch (error) {
        // JWT invalid but continue with cleanup
        logger.debug("Invalid token during logout:", error);
      }
    }

    next();
  } catch (error: any) {
    logger.error("Logout authentication error:", error);
    next();
  }
};

/**
 * Role-based access control middleware - unchanged for compatibility
 */
export const requireRole = (requiredRole: string) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = req.user;

    if (!user) {
      return next(new AuthenticationError("Authentication required"));
    }

    const roleHierarchy = {
      super_admin: 5,
      co_admin: 4,
      kantor_pusat: 3,
      kanwil_djpb: 2,
      kppn: 1,
      lainnya: 0,
    };

    const userLevel = roleHierarchy[user.role as keyof typeof roleHierarchy] || 0;
    const requiredLevel = roleHierarchy[requiredRole as keyof typeof roleHierarchy] || 0;

    if (userLevel < requiredLevel) {
      return next(new AuthenticationError("Insufficient permissions"));
    }

    next();
  };
};

/**
 * Require admin role middleware
 */
export const requireAdmin = requireRole("co_admin");

/**
 * Require super admin role middleware
 */
export const requireSuperAdmin = requireRole("super_admin");

export default {
  authenticate,
  optionalAuthenticate,
  logoutAuthenticate,
  requireRole,
  requireAdmin,
  requireSuperAdmin,
};

/**
 * Refresh tokens if needed (auto-refresh logic)
 * Implements distributed locking to prevent race conditions during concurrent token refresh
 */
async function maybeRefreshTokensIfNeeded(
  req: Request,
  res: Response,
  user: any,
  payload: { exp?: number },
  tokenHash: string,
): Promise<string> {
  const exp = payload?.exp;
  if (!exp) {
    return tokenHash;
  }

  const timeRemainingMs = exp * 1000 - Date.now();
  const thresholdMs = AUTO_REFRESH_THRESHOLD_SECONDS * 1000;

  if (timeRemainingMs > thresholdMs) {
    return tokenHash;
  }

  if (timeRemainingMs <= 0) {
    throw new AuthenticationError("Session expired");
  }

  const requestAny = req as any;
  const cookies = (requestAny.cookies || {}) as Record<string, string>;
  const refreshToken = cookies[COOKIE_NAMES.REFRESH];

  if (!refreshToken) {
    // Without refresh token we cannot rotate cookies silently; allow request to continue.
    logger.debug("[Auth AutoRefresh] Skipping auto refresh: refresh cookie missing.");
    return tokenHash;
  }

  // Generate a unique lock key for this user's token refresh operation
  const lockKey = `auth:refresh_lock:${user.id}`;

  // Import distributed lock manager
  const { executeWithLock } = await import("../utils/lockManager.js");

  // Execute token refresh under distributed lock to prevent race conditions
  return await executeWithLock(
    lockKey,
    async () => {
      logger.info(`[Auth AutoRefresh] Starting token refresh for user ${user.id}`);

      const { payload: refreshPayload } = await verifyRefreshToken(refreshToken);

      if (refreshPayload.userId !== user.id) {
        throw new AuthenticationError("Session invalidated");
      }

      // Check if access token is blacklisted before attempting refresh
      const { TokenBlacklistService } = await import("../services/tokenBlacklist.service.js");
      const blacklistEntry = await TokenBlacklistService.isBlacklisted(tokenHash);
      if (blacklistEntry) {
        logger.info(`[Auth AutoRefresh] Access token blacklisted for user ${user.id}, rejecting refresh`);
        throw new AuthenticationError("Token has been revoked");
      }

      const { Session } = await import("../models/index.js");
      const activeSession: any = await Session.findOne({
        where: {
          token_hash: tokenHash,
          user_id: user.id,
          is_active: true,
        },
      });

      if (!activeSession) {
        throw new AuthenticationError("Session invalidated");
      }

      const { getSessionConfig } = await import("../config/sessionConfig.js");
      const roleConfig = getSessionConfig(user.role);

      // Burn the used refresh token mapping (best effort), mirroring /auth/refresh atomic delete
      try {
        const refreshHash = hashToken(refreshToken);
        await (await import("../modules/auth/services/session/config.js")).sessionCache.del(
          `user_refresh:${user.id}:${refreshHash}`,
        );
      } catch {}

      // Versioned rotation like /auth/refresh
      const newVersion = (typeof refreshPayload.version === 'number' ? refreshPayload.version : 1) + 1;
      const { generateAccessToken, generateRefreshToken } = await import("../utils/jwt.js");
      const newAccessToken = await generateAccessToken({ id: user.id, username: user.username, role: user.role });
      const newRefreshToken = await generateRefreshToken({ id: user.id, role: user.role, refreshTokenVersion: newVersion });

      const newAccessHash = hashToken(newAccessToken.token);
      const newRefreshHash = hashToken(newRefreshToken.token);

      await Session.update(
        {
          token_hash: newAccessHash,
          refresh_token_hash: newRefreshHash,
          refresh_token_version: newVersion,
          last_activity: new Date(),
        },
        { where: { id: activeSession.id } },
      );

      try {
        const { cache } = await import("../services/cache.js");
        await cache.del(`session:token_active:${tokenHash}`);
      } catch (cacheErr) {
        logger.debug("[Auth AutoRefresh] Failed pre-invalidating old token cache:", cacheErr);
      }

      const { cleanupSessionCache, prefillSessionCache } = await import("./auth/CacheValidator.js");

      // Clean up old session
      await cleanupSessionCache(user.id, tokenHash);

      // Prefill cache with new session mappings and seed refresh mapping for anti-reuse checks
      await prefillSessionCache(user.id, user.role, newAccessHash, Date.now());
      try {
        const { sessionCache } = await import("../modules/auth/services/session/config.js");
        await sessionCache.set(
          `user_refresh:${user.id}:${newRefreshHash}`,
          user.id,
          roleConfig.refreshTokenTTL,
        );
      } catch {}

      CookieManager.setAuthCookies(res, newAccessToken.token, newRefreshToken.token);

      await resetCsrfForRotatedSession(req, res, tokenHash, newAccessHash);

      logger.info(
        `[Auth AutoRefresh] ✅ Successfully rotated access token for user ${user.id} with ${Math.max(
          0,
          Math.floor(timeRemainingMs / 1000),
        )}s remaining (v${newVersion}).`,
      );

      return newAccessHash;
    },
    {
      // Lock configuration for token refresh
      ttl: 5000, // 5 seconds TTL
      retries: 3,
      retryDelay: 100,
      acquireTimeout: 2000, // 2 seconds to acquire lock
    }
  );
}
