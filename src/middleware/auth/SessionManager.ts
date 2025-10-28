/**
 * Session Management Module
 * Handles session validation, cache management, and activity tracking
 */

import { Request, Response, NextFunction } from "express";
import { Op } from "sequelize";
import { sessionCache } from "../../modules/auth/services/session/config.js";
import { AuthenticationError } from "../../utils/standardErrors.js";
import logger from "../../config/logger.js";
import { config } from "../../config/index.js";

/**
 * Validate session mappings using centralized cache configuration
 */
export async function validateSessionMappings(
  userId: string,
  userRole: string,
  tokenHash: string,
  path: string
): Promise<void> {
  try {
    // Check if token is blacklisted FIRST
    const { TokenBlacklistService } = await import("../../services/tokenBlacklist.service.js");
    const blacklistEntry = await TokenBlacklistService.isBlacklisted(tokenHash);
    if (blacklistEntry) {
      logger.info(`[SessionManager] Token blacklisted for user ${userId}, reason: ${blacklistEntry.reason}`);
      // Clear cache mappings
      await Promise.all([
        sessionCache.del(`user_session:${userId}`),
        sessionCache.del(`token_active:${tokenHash}`),
      ]).catch(() => {});
      throw new AuthenticationError("Session invalidated");
    }

    const [currentSessionHash, activeUserId] = await Promise.all([
      sessionCache.get(`user_session:${userId}`),
      sessionCache.get(`token_active:${tokenHash}`)
    ]);

    logger.info(`[SessionManager.validateMappings] Cache check - user_session:${userId} = ${currentSessionHash?.slice(0, 12) ?? 'null'}...`);
    logger.info(`[SessionManager.validateMappings] Cache check - token_active:${tokenHash.slice(0, 12)}... = ${activeUserId}`);

    // Debug logging with reduced verbosity in production
    if (config.app.env === "development") {
      const debugTokenSlice = tokenHash.slice(0, 12);
      const debugCurrentSlice = currentSessionHash ? currentSessionHash.slice(0, 12) : 'null';
      logger.debug(`[SessionManager] userId=${userId}, path=${path}, userSessionHash=${debugCurrentSlice}..., tokenActive=${activeUserId}, tokenHash=${debugTokenSlice}...`);
    }

    // Fast-path: both mappings are present and consistent
    if (activeUserId === String(userId) && currentSessionHash === tokenHash) {
      logger.info(`[SessionManager.validateMappings] ✅ Fast-path: Cache mappings consistent, validation passed`);
      return;
    }

    logger.info(`[SessionManager.validateMappings] ⚠️ Cache miss/mismatch - activeUserId match: ${activeUserId === String(userId)}, currentSessionHash match: ${currentSessionHash === tokenHash}`);

    // Cache miss or mismatch → graceful DB fallback to avoid false logouts
    logger.info(
      `[SessionManager] Cache miss/mismatch for user ${userId} (path=${path}). Falling back to DB validation.`
    );

    const now = new Date();
    const { Session } = await import("../../models/index.js");
    const dbSession: any = await Session.findOne({
      where: { token_hash: tokenHash, user_id: userId, is_active: true, expires_at: { [Op.gt]: now } },
      attributes: ["id", "last_activity", "expires_at"],
    });

    logger.info(`[SessionManager.validateMappings] DB query result - Session found: ${!!dbSession}, ID: ${dbSession?.id}, LastActivity: ${dbSession?.last_activity}`);

    if (!dbSession) {
      logger.warn(`[SessionManager.validateMappings] ❌ No active session found in DB`);
      // Truly invalid → clear any stale cache remnants
      await Promise.all([
        sessionCache.del(`user_session:${userId}`),
        sessionCache.del(`token_active:${tokenHash}`),
      ]).catch(() => {});
      throw new AuthenticationError("Session invalidated");
    }

    logger.info(`[SessionManager.validateMappings] ✅ DB session found and valid`);

    // Enforce inactivity using Redis-tracked last_activity when available
    const { getSessionConfig } = await import("../../config/sessionConfig.js");
    const roleConfig = getSessionConfig(userRole);

    logger.info(`[SessionManager.validateMappings] Inactivity check - Role: ${userRole}, Timeout: ${roleConfig.inactivityTimeout}s`);

    let lastActivityMs: number | null = null;
    try {
      const redisLast = await sessionCache.get(`last_activity:${tokenHash}`);
      logger.info(`[SessionManager.validateMappings] Redis last_activity: ${redisLast}`);

      if (redisLast !== null && redisLast !== undefined) {
        const parsed = Number(redisLast);
        if (!Number.isNaN(parsed) && parsed > 0) {
          lastActivityMs = parsed;
          logger.info(`[SessionManager.validateMappings] Using Redis last_activity: ${new Date(lastActivityMs).toISOString()}`);
        }
      }
    } catch (e) {
      logger.warn(`[SessionManager.validateMappings] Failed to get Redis last_activity: ${e}`);
    }

    if (!lastActivityMs) {
      logger.info(`[SessionManager.validateMappings] No Redis last_activity, using DB last_activity`);
      const last = dbSession.last_activity ? new Date(dbSession.last_activity).getTime() : 0;
      lastActivityMs = last || 0;
      logger.info(`[SessionManager.validateMappings] DB last_activity: ${dbSession.last_activity}, timestamp: ${lastActivityMs}`);

      // ADD: Check inactivity even when using DB fallback
      const inactiveMs = Date.now() - lastActivityMs;
      logger.info(`[SessionManager.validateMappings] Inactivity check (DB) - Now: ${new Date().toISOString()}, LastActivity: ${new Date(lastActivityMs).toISOString()}, Inactive: ${Math.floor(inactiveMs/1000)}s, Timeout: ${roleConfig.inactivityTimeout}s`);

      if (inactiveMs >= roleConfig.inactivityTimeout * 1000) {
        logger.error(`[SessionManager.validateMappings] ❌ INACTIVITY TIMEOUT - Inactive: ${Math.floor(inactiveMs/1000)}s >= Timeout: ${roleConfig.inactivityTimeout}s`);
        throw new AuthenticationError("Session expired due to inactivity");
      }

      logger.info(`[SessionManager.validateMappings] ✅ Inactivity check passed (from DB)`);
    }

    const inactiveMs = lastActivityMs ? Date.now() - lastActivityMs : Number.POSITIVE_INFINITY;
    logger.info(`[SessionManager.validateMappings] Final inactivity check - Inactive: ${Math.floor(inactiveMs/1000)}s, Timeout: ${roleConfig.inactivityTimeout}s`);

    if (inactiveMs >= roleConfig.inactivityTimeout * 1000) {
      // Mark session inactive and clear caches
      logger.error(`[SessionManager.validateMappings] ❌ INACTIVITY TIMEOUT - Inactive: ${Math.floor(inactiveMs/1000)}s >= Timeout: ${roleConfig.inactivityTimeout}s`);
      logger.info(`[SessionManager] User ${userId} timeout: ${Math.floor(inactiveMs/1000)}s/${roleConfig.inactivityTimeout}s`);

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
    logger.info(`[SessionManager] Restored session cache mappings from DB for user ${userId}`);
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
export async function extendActiveSession(
  user: any,
  tokenHash: string
): Promise<void> {
  try {
    const { Session } = await import("../../models/index.js");
    const { getSessionConfig } = await import("../../config/sessionConfig.js");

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
        logger.info(`[SessionManager] User ${user.id} exceeded inactivity timeout (${inactiveSeconds}s), logging out`);

        // Deactivate session and clear cache
        await Promise.all([
          Session.update({ is_active: false }, { where: { token_hash: tokenHash } }),
          sessionCache.del(`user_session:${user.id}`),
          sessionCache.del(`token_active:${tokenHash}`),
          sessionCache.del(`last_activity:${tokenHash}`),
        ]);

        // Clear all refresh keys for this user (pattern)
        try {
          const { cache } = await import("../../services/cache.js");
          await cache.clearPattern(`user_refresh:${user.id}:*`);
        } catch {}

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
        logger.warn('[SessionManager] Failed to update last_activity:', err);
        // Don't throw - session should continue working
      }

      if (config.app.env === "development") {
        logger.debug(
          `[SessionManager] Extended cache TTL for active user ${user.id} ` +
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
    logger.debug('[SessionManager] Failed to track activity:', activityErr.message);
  }
}

/**
 * Enforce absolute session timeout from database record
 * Minimal read (indexed by token_hash); clears mappings on expiry
 */
export async function enforceAbsoluteTimeout(
  userId: string,
  tokenHash: string
): Promise<void> {
  try {
    const { Session } = await import("../../models/index.js");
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
      ]).catch(() => {});
      try {
        const { cache } = await import("../../services/cache.js");
        await cache.clearPattern(`user_refresh:${userId}:*`);
      } catch {}
      throw new AuthenticationError("Session invalidated");
    }

    const expiresAt = session.expires_at ? new Date(session.expires_at) : null;
    if (expiresAt && expiresAt.getTime() <= now.getTime()) {
      // Deactivate and clear caches
      await Session.update({ is_active: false }, { where: { id: session.id } });
      await Promise.all([
        sessionCache.del(`user_session:${userId}`),
        sessionCache.del(`token_active:${tokenHash}`),
      ]).catch(() => {});
      try {
        const { cache } = await import("../../services/cache.js");
        await cache.clearPattern(`user_refresh:${userId}:*`);
      } catch {}
      throw new AuthenticationError("Session expired due to absolute timeout");
    }
  } catch (err: any) {
    if (err instanceof AuthenticationError) throw err;
    // Fail safe: do not allow potentially over-extended sessions when DB errors
    throw new AuthenticationError("Authentication failed");
  }
}

/**
 * Main session validation middleware
 */
export const SessionManager = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const user = (req as any).user;
    const tokenHash = (req as any).tokenHash;

    logger.info(`[SessionManager] Starting for user: ${user?.id}, path: ${req.path}, tokenHash: ${tokenHash?.slice(0, 12)}...`);

    if (!user || !tokenHash) {
      logger.error(`[SessionManager] ❌ Missing user or tokenHash - User: ${!!user}, TokenHash: ${!!tokenHash}`);
      throw new AuthenticationError("Session validation failed");
    }

    // Validate session mappings
    logger.info(`[SessionManager] Step 1: Validating session mappings...`);
    await validateSessionMappings(user.id, user.role, tokenHash, req.path);
    logger.info(`[SessionManager] ✅ Session mappings valid`);

    // Enforce absolute timeout
    logger.info(`[SessionManager] Step 2: Enforcing absolute timeout...`);
    await enforceAbsoluteTimeout(user.id, tokenHash);
    logger.info(`[SessionManager] ✅ Absolute timeout check passed`);

    // Extend active session with sliding window
    logger.info(`[SessionManager] Step 3: Extending active session...`);
    await extendActiveSession(user, tokenHash);
    logger.info(`[SessionManager] ✅ Session extended successfully`);

    logger.info(`[SessionManager] ✅ All checks passed for user: ${user.id}`);
    next();
  } catch (error: any) {
    logger.error(`[SessionManager] ❌ Session validation failed for user: ${(req as any).user?.id}, error: ${error.message}`, error.stack);
    if (error instanceof AuthenticationError) {
      throw error;
    }
    logger.error("Session manager error:", error);
    throw new AuthenticationError("Session validation failed");
  }
};
