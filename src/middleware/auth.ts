/**
 * Simplified Authentication Middleware
 * Uses new HTTP-only cookie system with clean JWT validation
 * Essential authentication with minimal complexity
 */

import { Request, Response, NextFunction } from "express";
import { Op } from "sequelize";
import { verifyAccessToken, extractToken, JWTError } from "../utils/jwt.js";
import { hashToken } from "../utils/tokenHash.js";
import { User } from "../models/index.js";
import { AuthenticationError } from "../utils/standardErrors.js";
import logger from "../config/logger.js";
import { sessionCache } from "../modules/auth/services/session/config.js";

// Extend Express Request interface
declare global {
  namespace Express {
    interface Request {
      user?: any;
      tokenHash?: string;
    }
  }
}

/**
 * Main authentication middleware
 * Validates JWT token from HTTP-only cookie or Authorization header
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
    
    // Debug logging
    logger.debug("[Auth Debug] Token extraction:", {
      hasAuthHeader: !!req.headers?.authorization,
      hasCookie: !!req.cookies?.access_token,
      cookieKeys: Object.keys(req.cookies || {}),
      path: req.path,
      method: req.method
    });

    if (!token) {
      return next(new AuthenticationError("Authentication required"));
    }

    // Generate token hash for session tracking
    const tokenHash = hashToken(token);
    (req as any).tokenHash = tokenHash;

    // Verify JWT token
    const { payload } = await verifyAccessToken(token);

    // Get user from database
    const user = await User.findByPk(payload.userId);
    if (!user || user.status !== "active") {
      return next(new AuthenticationError("User not found or inactive"));
    }

    // Enforce single-session via cache mapping (no DB session read)
    // CRITICAL: Check BOTH mappings - if either fails, reject immediately
    try {
      const [currentSessionHash, activeUserId] = await Promise.all([
        sessionCache.get(`user_session:${payload.userId}`),
        sessionCache.get(`token_active:${tokenHash}`)
      ]);

      // CRITICAL DEBUG: Log session cache state for debugging 401 issues
      const debugTokenSlice = tokenHash.slice(0, 12);
      const debugCurrentSlice = currentSessionHash ? currentSessionHash.slice(0, 12) : 'null';
      logger.debug(`[Auth Session Cache] userId=${payload.userId}, path=${req.path}, userSessionHash=${debugCurrentSlice}..., tokenActive=${activeUserId}, tokenHash=${debugTokenSlice}...`);

      // Helper: optional DB fallback to preserve availability if cache is stale/missing
      const enableDbFallback = process.env.AUTH_DB_FALLBACK_ON_CACHE_MISS === "1";
      const tryDbFallback = async (): Promise<boolean> => {
        try {
          const { Session } = await import("../models/index.js");
          const activeSession = await (Session as any).findOne({
            where: {
              token_hash: tokenHash,
              user_id: user.id,
              is_active: true,
              expires_at: { [Op.gt]: new Date() },
            },
          });
          if (!activeSession) return false;

          // Repair cache mappings with role-based TTLs
          try {
            const { getSessionConfig } = await import("../config/sessionConfig.js");
            const roleCfg = (getSessionConfig as any)(user.role);
            await Promise.all([
              sessionCache.set(`user_session:${user.id}`, tokenHash, roleCfg.accessTokenTTL),
              sessionCache.set(`token_active:${tokenHash}`, String(user.id), roleCfg.accessTokenTTL),
            ]);
            logger.info(
              `[Auth Fallback] Repaired session mappings from DB for user ${user.id} token ${tokenHash.slice(0,12)}...`,
            );
          } catch (repairErr: any) {
            logger.warn(`[Auth Fallback] Mapping repair failed: ${repairErr.message}`);
          }
          return true;
        } catch (dbErr: any) {
          logger.warn(`[Auth Fallback] DB check failed: ${dbErr.message}`);
          return false;
        }
      };

      // First check: Is this token still marked as active?
      if (!activeUserId || activeUserId !== String(user.id)) {
        logger.warn(
          `[Auth] Token not active for user ${payload.userId}: tokenActive=${activeUserId}, user=${user.id}, path=${req.path}`,
        );
        if (enableDbFallback) {
          const recovered = await tryDbFallback();
          if (recovered) {
            // Attach user and continue
            req.user = mapUserForRequest(user);
            return next();
          }
        }
        return next(new AuthenticationError("Session invalidated"));
      }

      // Second check: Is this the current session for this user?
      if (!currentSessionHash || currentSessionHash !== tokenHash) {
        logger.warn(
          `[Auth] Session mapping mismatch for user ${payload.userId}: expected=${currentSessionHash?.toString()?.slice(0,12)}..., got=${tokenHash.slice(0,12)}..., path=${req.path}`,
        );
        // Proactively clean up stale token
        await sessionCache.del(`token_active:${tokenHash}`).catch(() => {});
        
        // Optional: best-effort DB cleanup of stale active rows
        if (process.env.AUTH_DB_CLEANUP_ON_MISMATCH === "1") {
          import("../models/index.js").then(async ({ Session }) => {
            try {
              await Session.update(
                { is_active: false },
                {
                  where: {
                    token_hash: tokenHash,
                    is_active: true,
                  },
                },
              );
              logger.debug(`[Auth] Marked stale session inactive in DB for token ${tokenHash.slice(0, 12)}...`);
            } catch (dbErr: any) {
              logger.debug(`[Auth] DB cleanup failed: ${dbErr.message}`);
            }
          }).catch(() => {});
        }
        
        // Optional DB fallback to allow request if DB session is valid
        if (enableDbFallback) {
          const recovered = await (async () => {
            try {
              const { Session } = await import("../models/index.js");
              const activeSession = await (Session as any).findOne({
                where: {
                  token_hash: tokenHash,
                  user_id: user.id,
                  is_active: true,
                  expires_at: { [Op.gt]: new Date() },
                },
              });
              if (!activeSession) return false;
              const { getSessionConfig } = await import("../config/sessionConfig.js");
              const roleCfg = (getSessionConfig as any)(user.role);
              await Promise.all([
                sessionCache.set(`user_session:${user.id}`, tokenHash, roleCfg.accessTokenTTL),
                sessionCache.set(`token_active:${tokenHash}`, String(user.id), roleCfg.accessTokenTTL),
              ]);
              logger.info(
                `[Auth Fallback] Mapping mismatch recovered via DB for user ${user.id} token ${tokenHash.slice(0,12)}...`,
              );
              return true;
            } catch {
              return false;
            }
          })();
          if (recovered) {
            req.user = mapUserForRequest(user);
            return next();
          }
        }

        return next(new AuthenticationError("Session invalidated"));
      }
    } catch (e: any) {
      logger.warn(`Session mapping check failed: ${e.message}, path=${req.path}`);
      return next(new AuthenticationError("Authentication failed"));
    }

    // CRITICAL FIX: Activity-based cache extension for active users (sliding window)
    // This prevents active users from being logged out due to cache expiry
    try {
      const { Session } = await import("../models/index.js");
      const { getSessionConfig } = await import("../config/sessionConfig.js");
      
      const session = await Session.findOne({
        where: { token_hash: tokenHash, is_active: true },
        attributes: ['last_activity', 'created_at'],
      });
      
      if (session) {
        const roleConfig = getSessionConfig(user.role);
        const lastActivity = new Date(session.last_activity);
        const now = new Date();
        const inactiveSeconds = (now.getTime() - lastActivity.getTime()) / 1000;
        
        // Check if user has exceeded inactivity timeout
        if (inactiveSeconds >= roleConfig.inactivityTimeout) {
          logger.info(
            `[Auth Activity] User ${user.id} exceeded inactivity timeout (${inactiveSeconds}s), logging out`
          );
          
          // Deactivate session
          await Session.update(
            { is_active: false },
            { where: { token_hash: tokenHash } }
          );
          
          // Clear cache
          await Promise.all([
            sessionCache.del(`user_session:${user.id}`),
            sessionCache.del(`token_active:${tokenHash}`),
            sessionCache.del(`user_refresh:${user.id}`),
          ]);
          
          return next(new AuthenticationError("Session expired due to inactivity"));
        }
        
        // User is active - extend cache TTL (sliding window)
        await Promise.all([
          sessionCache.set(`user_session:${user.id}`, tokenHash, roleConfig.accessTokenTTL),
          sessionCache.set(`token_active:${tokenHash}`, String(user.id), roleConfig.accessTokenTTL),
        ]);
        
        // Update last_activity in DB (async, don't block request)
        Session.update(
          { last_activity: now },
          { where: { token_hash: tokenHash } }
        ).catch(err => logger.debug('[Auth Activity] Failed to update last_activity:', err));
        
        logger.debug(
          `[Auth Activity] Extended cache TTL for active user ${user.id} ` +
          `(inactive: ${inactiveSeconds.toFixed(0)}s, threshold: ${roleConfig.inactivityTimeout}s)`
        );
      }
    } catch (activityErr: any) {
      // Don't fail request if activity tracking fails
      logger.debug('[Auth Activity] Failed to track activity:', activityErr.message);
    }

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
 * Optional authentication middleware
 * Doesn't fail if no token, but attaches user if valid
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
 * Logout authentication middleware
 * Gets session info but doesn't fail for logout cleanup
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
 * Role-based access control middleware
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
