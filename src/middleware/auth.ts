/**
 * Updated Authentication Middleware
 * Integrates new modular auth components with centralized configuration
 * Maintains backward compatibility while simplifying complexity
 */

import { Request, Response, NextFunction } from "express";
import { Op } from "sequelize";
import {
  verifyAccessToken,
  extractToken,
  JWTError,
  verifyRefreshToken,
  generateTokens,
} from "../utils/jwt.js";
import { hashToken } from "../utils/tokenHash.js";
import { User } from "../models/index.js";
import { AuthenticationError } from "../utils/standardErrors.js";
import logger from "../config/logger.js";
import { config } from "../config/index.js";
import { sessionCache } from "../modules/auth/services/session/config.js";
import { CookieManager, COOKIE_NAMES } from "../config/cookies.js";
import {
  createSessionCSRFToken,
  clearSessionCSRF,
  createTokenIdentifier,
  createAnonymousIdentifier,
} from "../utils/csrfUnified.js";

// Import new modular auth components
import { validateToken, AuthenticatedRequest as TokenRequest } from "./auth/tokenValidator.js";
import { validateSession, AuthenticatedRequest as SessionRequest } from "./auth/sessionValidator.js";
import { handleAuthError } from "./auth/authErrorHandler.js";

// Express Request augmentation moved to src/types/express/index.d.ts

const DEFAULT_AUTO_REFRESH_THRESHOLD_SECONDS = 5 * 60; // 5 minutes
const AUTO_REFRESH_THRESHOLD_SECONDS = Number.parseInt(
  process.env.AUTH_ACCESS_AUTO_REFRESH_THRESHOLD_SECONDS || "",
  10,
) || DEFAULT_AUTO_REFRESH_THRESHOLD_SECONDS;

/**
 * Main authentication middleware - updated version
 * Uses centralized config and integrates new auth modules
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
    // Extract token (priority: Authorization header > HTTP-only cookie)
    const token = extractToken(req);
    
    // Debug logging with centralized config
    if (config.app.env === "development") {
      logger.debug("[Auth Debug] Token extraction:", {
        hasAuthHeader: !!req.headers?.authorization,
        hasCookie: !!req.cookies?.access_token,
        cookieKeys: Object.keys(req.cookies || {}),
        path: req.path,
        method: req.method
      });
    }

    if (!token) {
      return next(new AuthenticationError("Authentication required"));
    }

    // Generate token hash for session tracking
    const tokenHash = hashToken(token);
    (req as any).tokenHash = tokenHash;

    // Verify JWT token using centralized config
    const { payload } = await verifyAccessToken(token);

    // Get user from database
    const user = await User.findByPk(payload.userId);
    if (!user || user.status !== "active") {
      return next(new AuthenticationError("User not found or inactive"));
    }

    // Enforce single-session via cache mapping (no DB session read)
    await validateSessionMappings(user.id, user.role, tokenHash, req.path);

    // Enforce absolute session timeout from DB to prevent overstaying sessions
    await enforceAbsoluteTimeout(user.id, tokenHash);

    // Activity-based cache extension for active users (sliding window)
    await extendActiveSession(user, tokenHash);

    const updatedTokenHash = await maybeRefreshTokensIfNeeded(req, res, user, payload, tokenHash);
    (req as any).tokenHash = updatedTokenHash;

    // Attach user to request
    req.user = mapUserForRequest(user);

    next();
  } catch (error: any) {
    if (error instanceof AuthenticationError || error instanceof JWTError) {
      return next(error);
    }
    logger.error("Authentication middleware error:", error);
    return next(new AuthenticationError("Authentication failed"));
  }
};

/**
 * Validate session mappings using centralized cache configuration
 */
async function validateSessionMappings(userId: string, userRole: string, tokenHash: string, path: string): Promise<void> {
  try {
    const [currentSessionHash, activeUserId] = await Promise.all([
      sessionCache.get(`user_session:${userId}`),
      sessionCache.get(`token_active:${tokenHash}`)
    ]);

    // Debug logging with reduced verbosity in production
    if (config.app.env === "development") {
      const debugTokenSlice = tokenHash.slice(0, 12);
      const debugCurrentSlice = currentSessionHash ? currentSessionHash.slice(0, 12) : 'null';
      logger.debug(`[Auth Session Cache] userId=${userId}, path=${path}, userSessionHash=${debugCurrentSlice}..., tokenActive=${activeUserId}, tokenHash=${debugTokenSlice}...`);
    }

    // Fast-path: both mappings are present and consistent
    if (activeUserId === String(userId) && currentSessionHash === tokenHash) {
      return;
    }

    // Cache miss or mismatch → graceful DB fallback to avoid false logouts
    logger.info(
      `[Auth] Cache miss/mismatch for user ${userId} (path=${path}). Falling back to DB validation.`
    );

    const now = new Date();
    const { Session } = await import("../models/index.js");
    const dbSession: any = await Session.findOne({
      where: { token_hash: tokenHash, user_id: userId, is_active: true, expires_at: { [Op.gt]: now } },
      attributes: ["id", "last_activity", "expires_at"],
    });

    if (!dbSession) {
      // Truly invalid → clear any stale cache remnants
      await Promise.all([
        sessionCache.del(`user_session:${userId}`),
        sessionCache.del(`token_active:${tokenHash}`),
      ]).catch(() => {});
      throw new AuthenticationError("Session invalidated");
    }

    // Enforce inactivity using Redis-tracked last_activity when available
    const { getSessionConfig } = await import("../config/sessionConfig.js");
    const roleConfig = getSessionConfig(userRole);

    let lastActivityMs: number | null = null;
    try {
      const redisLast = await sessionCache.get(`last_activity:${tokenHash}`);
      if (redisLast !== null && redisLast !== undefined) {
        const parsed = Number(redisLast);
        if (!Number.isNaN(parsed) && parsed > 0) {
          lastActivityMs = parsed;
        }
      }
    } catch {}

    if (!lastActivityMs) {
      const last = dbSession.last_activity ? new Date(dbSession.last_activity).getTime() : 0;
      lastActivityMs = last || 0;
      
      // ADD: Check inactivity even when using DB fallback
      const inactiveMs = Date.now() - lastActivityMs;
      if (inactiveMs >= roleConfig.inactivityTimeout * 1000) {
        throw new AuthenticationError("Session expired due to inactivity");
      }
    }

    const inactiveMs = lastActivityMs ? Date.now() - lastActivityMs : Number.POSITIVE_INFINITY;
    if (inactiveMs >= roleConfig.inactivityTimeout * 1000) {
      // Mark session inactive and clear caches
      logger.info(`[Auth Timeout] User ${userId} timeout: ${Math.floor(inactiveMs/1000)}s/${roleConfig.inactivityTimeout}s`);
      // Emit metric for monitoring (placeholder - implement based on your metrics system)
      // metrics.increment('auth.inactivity_timeout', { role: userRole, timeout_seconds: roleConfig.inactivityTimeout });
      
      await Session.update({ is_active: false }, { where: { id: dbSession.id } }).catch(() => {});
      await Promise.all([
        sessionCache.del(`user_session:${userId}`),
        sessionCache.del(`token_active:${tokenHash}`),
        sessionCache.del(`last_activity:${tokenHash}`),
      ]).catch(() => {});
      throw new AuthenticationError("Session expired due to inactivity");
    }

    // Session is valid → restore cache mappings with proper TTL
    await Promise.all([
      sessionCache.set(`user_session:${userId}`, tokenHash, roleConfig.accessTokenTTL),
      sessionCache.set(`token_active:${tokenHash}`, String(userId), roleConfig.accessTokenTTL),
      sessionCache.set(`last_activity:${tokenHash}`, Date.now(), roleConfig.inactivityTimeout + 60), // +1min buffer
    ]);
    logger.info(`[Auth] Restored session cache mappings from DB for user ${userId}`);
  } catch (e: any) {
    if (e instanceof AuthenticationError) {
      throw e;
    }
    logger.warn(`Session mapping check failed: ${e.message}, path=${path}`);
    throw new AuthenticationError("Authentication failed");
  }
}

/**
 * Extend active session with sliding window using centralized config
 */
async function extendActiveSession(user: any, tokenHash: string): Promise<void> {
  try {
    const { Session } = await import("../models/index.js");
    const { getSessionConfig } = await import("../config/sessionConfig.js");
    
    const session = await Session.findOne({
      where: { token_hash: tokenHash, is_active: true },
      attributes: ['last_activity', 'created_at'],
    });
    
    if (session) {
      const roleConfig = getSessionConfig(user.role);
      // Prefer Redis-tracked last_activity to avoid DB write latency races
      let lastActivity: Date;
      try {
        const redisLast = await sessionCache.get(`last_activity:${tokenHash}`);
        if (redisLast !== null && redisLast !== undefined) {
          const parsed = Number(redisLast);
          if (!Number.isNaN(parsed) && parsed > 0) {
            lastActivity = new Date(parsed);
          } else {
            lastActivity = new Date(session.last_activity);
          }
        } else {
          lastActivity = new Date(session.last_activity);
        }
      } catch {
        lastActivity = new Date(session.last_activity);
      }
      const now = new Date();
      const inactiveSeconds = (now.getTime() - lastActivity.getTime()) / 1000;
      
      // Check if user has exceeded inactivity timeout
      if (inactiveSeconds >= roleConfig.inactivityTimeout) {
        logger.info(`[Auth Activity] User ${user.id} exceeded inactivity timeout (${inactiveSeconds}s), logging out`);
        
        // Deactivate session and clear cache
        await Promise.all([
          Session.update({ is_active: false }, { where: { token_hash: tokenHash } }),
          sessionCache.del(`user_session:${user.id}`),
          sessionCache.del(`token_active:${tokenHash}`),
          sessionCache.del(`user_refresh:${user.id}`),
          sessionCache.del(`last_activity:${tokenHash}`),
        ]);
        
        throw new AuthenticationError("Session expired due to inactivity");
      }
      
      // User is active - extend cache TTL (sliding window)
      await Promise.all([
        sessionCache.set(`user_session:${user.id}`, tokenHash, roleConfig.accessTokenTTL),
        sessionCache.set(`token_active:${tokenHash}`, String(user.id), roleConfig.accessTokenTTL),
        // Track last activity in Redis with inactivity timeout TTL + buffer to enable sliding window
        sessionCache.set(`last_activity:${tokenHash}`, Date.now(), roleConfig.inactivityTimeout + 60), // +1min buffer
      ]);
      
      // Update last_activity in DB (synchronous for consistency)
      try {
        await Session.update(
          { last_activity: now },
          { where: { token_hash: tokenHash } }
        );
      } catch (err) {
        logger.warn('[Auth Activity] Failed to update last_activity:', err);
        // Don't throw - session should continue working
      }
      
      if (config.app.env === "development") {
        logger.debug(
          `[Auth Activity] Extended cache TTL for active user ${user.id} ` +
          `(inactive: ${inactiveSeconds.toFixed(0)}s, threshold: ${roleConfig.inactivityTimeout}s, ` +
          `redis_ttl: ${roleConfig.inactivityTimeout + 60}s)`
        );
      }
    }
  } catch (activityErr: any) {
    if (activityErr instanceof AuthenticationError) {
      throw activityErr;
    }
    // Don't fail request if activity tracking fails
    logger.debug('[Auth Activity] Failed to track activity:', activityErr.message);
  }
}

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
  if (requestAny.__autoRefreshInFlight) {
    return tokenHash;
  }

  const cookies = (requestAny.cookies || {}) as Record<string, string>;
  const refreshToken = cookies[COOKIE_NAMES.REFRESH];

  if (!refreshToken) {
    // Without refresh token we cannot rotate cookies silently; allow request to continue.
    logger.debug("[Auth AutoRefresh] Skipping auto refresh: refresh cookie missing.");
    return tokenHash;
  }

  requestAny.__autoRefreshInFlight = true;

  try {
    const { payload: refreshPayload } = await verifyRefreshToken(refreshToken);

    if (refreshPayload.userId !== user.id) {
      throw new AuthenticationError("Session invalidated");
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

    const { accessToken: newAccessToken, refreshToken: newRefreshToken } = await generateTokens({
      id: user.id,
      username: user.username,
      role: user.role,
    });

    const newAccessHash = hashToken(newAccessToken.token);
    const newRefreshHash = hashToken(newRefreshToken.token);

    await Session.update(
      {
        token_hash: newAccessHash,
        refresh_token_hash: newRefreshHash,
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

    await Promise.all([
      sessionCache.set(`user_session:${user.id}`, newAccessHash, roleConfig.accessTokenTTL),
      sessionCache.set(`user_refresh:${user.id}`, newRefreshHash, roleConfig.refreshTokenTTL),
      sessionCache.set(`token_active:${newAccessHash}`, String(user.id), roleConfig.accessTokenTTL),
      sessionCache.set(`last_activity:${newAccessHash}`, Date.now(), roleConfig.inactivityTimeout + 60),
      sessionCache.del(`token_active:${tokenHash}`),
      sessionCache.del(`last_activity:${tokenHash}`),
    ]);

    const verifyUserSession = await sessionCache.get(`user_session:${user.id}`);
    const verifyTokenActive = await sessionCache.get(`token_active:${newAccessHash}`);

    if (verifyUserSession !== newAccessHash || verifyTokenActive !== String(user.id)) {
      throw new AuthenticationError("Session cache verification failed");
    }

    CookieManager.setAuthCookies(res, newAccessToken.token, newRefreshToken.token);

    await resetCsrfForRotatedSession(req, res, tokenHash, newAccessHash);

    logger.debug(
      `[Auth AutoRefresh] Rotated access token for user ${user.id} with ${Math.max(
        0,
        Math.floor(timeRemainingMs / 1000),
      )}s remaining.`,
    );

    return newAccessHash;
  } finally {
    requestAny.__autoRefreshInFlight = false;
  }
}

async function resetCsrfForRotatedSession(
  req: Request,
  res: Response,
  previousTokenHash: string,
  newTokenHash: string,
): Promise<void> {
  try {
    if (previousTokenHash && previousTokenHash !== newTokenHash) {
      try {
        await clearSessionCSRF(createTokenIdentifier(previousTokenHash));
      } catch (err) {
        logger.debug("[Auth AutoRefresh] Failed clearing previous CSRF token:", (err as Error).message);
      }
    }

    const requestAny = req as any;
    const anonymousCsrfId = requestAny.cookies?.[COOKIE_NAMES.CSRF_SESSION];
    if (typeof anonymousCsrfId === "string" && anonymousCsrfId.length > 0) {
      try {
        await clearSessionCSRF(createAnonymousIdentifier(anonymousCsrfId));
      } catch (err) {
        logger.debug("[Auth AutoRefresh] Failed clearing anonymous CSRF token:", (err as Error).message);
      }
    }

    const csrfIdentifier = createTokenIdentifier(newTokenHash);
    const csrfToken = await createSessionCSRFToken(csrfIdentifier);
    CookieManager.setCSRFToken(res, csrfToken);
    CookieManager.clearCSRFSession(res);
  } catch (error) {
    logger.warn("[Auth AutoRefresh] CSRF rotation failed:", (error as Error).message);
    throw new AuthenticationError("Session validation failed");
  }
}

/** 
 * Enforce absolute session timeout from database record
 * Minimal read (indexed by token_hash); clears mappings on expiry
 */
async function enforceAbsoluteTimeout(userId: string, tokenHash: string): Promise<void> {
  try {
    const { Session } = await import("../models/index.js");
    const now = new Date();

    const session: any = await Session.findOne({
      where: { token_hash: tokenHash, user_id: userId, is_active: true },
      attributes: ["id", "expires_at"],
    });

    if (!session) {
      // Stale mappings – clear and invalidate
      await Promise.all([
        sessionCache.del(`user_session:${userId}`),
        sessionCache.del(`token_active:${tokenHash}`),
        sessionCache.del(`user_refresh:${userId}`),
      ]).catch(() => {});
      throw new AuthenticationError("Session invalidated");
    }

    const expiresAt = session.expires_at ? new Date(session.expires_at) : null;
    if (expiresAt && expiresAt.getTime() <= now.getTime()) {
      // Deactivate and clear caches
      await Session.update({ is_active: false }, { where: { id: session.id } });
      await Promise.all([
        sessionCache.del(`user_session:${userId}`),
        sessionCache.del(`token_active:${tokenHash}`),
        sessionCache.del(`user_refresh:${userId}`),
      ]).catch(() => {});
      throw new AuthenticationError("Session expired due to absolute timeout");
    }
  } catch (err: any) {
    if (err instanceof AuthenticationError) throw err;
    // Fail safe: do not allow potentially over-extended sessions when DB errors
    throw new AuthenticationError("Authentication failed");
  }
}

/**
 * Optional authentication middleware - unchanged for compatibility
 */
export const optionalAuthenticate = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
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
        req.user = mapUserForRequest(user);
      } else {
        req.user = null;
      }
    } catch (error) {
      req.user = null;
    }

    next();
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
        const user = await User.findByPk(payload.userId);

        if (user && user.status === "active") {
          req.user = mapUserForRequest(user);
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

function mapUserForRequest(user: any) {
  const kdKanwil =
    user?.kd_kanwil ??
    user?.kdKanwil ??
    user?.kdkanwil ??
    null;

  const kdKppn =
    user?.kd_kppn ??
    user?.kdKppn ??
    user?.kdkppn ??
    null;

  return {
    id: user.id,
    username: user.username,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    kd_kanwil: kdKanwil,
    kdKanwil: kdKanwil,
    kdkanwil: kdKanwil,
    kd_kppn: kdKppn,
    kdKppn: kdKppn,
    kdkppn: kdKppn,
  };
}
