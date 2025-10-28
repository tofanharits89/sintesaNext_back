/**
 * Session Validation Service
 * Validates session mappings using cache and database fallback with graceful recovery.
 */

import { Op } from "sequelize";
import { sessionCache } from "../../modules/auth/services/session/config.js";
import { AuthenticationError } from "../../utils/standardErrors.js";
import logger from "../../config/logger.js";
import { config } from "../../config/index.js";
import { CACHE_KEYS } from "./types.js";
import { retrySessionRecovery } from "./SessionRecoveryService.js";

/**
 * Validate session mappings using centralized cache configuration
 *
 * @param userId - User ID to validate
 * @param userRole - User role for session config
 * @param tokenHash - Token hash to validate
 * @param path - Request path for logging
 * @param recoveryContext - Optional context for session recovery (req, res)
 */
export async function validateSessionMappings(
  userId: string,
  userRole: string,
  tokenHash: string,
  path: string,
  recoveryContext?: { req: any; res: any }
): Promise<void> {
  try {
    // Check if token is blacklisted FIRST
    const { TokenBlacklistService } = await import("../../services/tokenBlacklist.service.js");
    const blacklistEntry = await TokenBlacklistService.isBlacklisted(tokenHash);
    if (blacklistEntry) {
      logger.info(`[SessionManager] Token blacklisted for user ${userId}, reason: ${blacklistEntry.reason}`);
      // Clear cache mappings
      await Promise.all([
        sessionCache.del(CACHE_KEYS.USER_SESSION(userId)),
        sessionCache.del(CACHE_KEYS.TOKEN_ACTIVE(tokenHash)),
      ]).catch(() => {});
      throw new AuthenticationError("Session invalidated");
    }

    const [currentSessionHash, activeUserId] = await Promise.all([
      sessionCache.get(CACHE_KEYS.USER_SESSION(userId)),
      sessionCache.get(CACHE_KEYS.TOKEN_ACTIVE(tokenHash))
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

      // Attempt silent session recovery with retry logic
      if (recoveryContext?.req && recoveryContext?.res) {
        try {
          const newTokenHash = await retrySessionRecovery(
            recoveryContext.req,
            recoveryContext.res,
            userId,
            userRole,
            tokenHash
          );

          // Recovery successful - update request with new token hash
          (recoveryContext.req as any).tokenHash = newTokenHash;

          logger.info(`[SessionManager] ✅ Session recovered successfully for user ${userId}`);

          // Continue validation with new session (recursive call with new token)
          // This will hit the fast-path since cache is now populated
          return await validateSessionMappings(userId, userRole, newTokenHash, path, recoveryContext);

        } catch (recoveryError: any) {
          logger.warn(`[SessionManager] Session recovery failed for user ${userId}: ${recoveryError.message}`);

          // All retries exhausted, clear cache and fail
          await Promise.all([
            sessionCache.del(CACHE_KEYS.USER_SESSION(userId)),
            sessionCache.del(CACHE_KEYS.TOKEN_ACTIVE(tokenHash)),
          ]).catch(() => {});

          throw new AuthenticationError(recoveryError.message || "Session invalidated");
        }
      } else {
        // No recovery context available (called from non-middleware context)
        logger.warn(`[SessionManager] No recovery context available for user ${userId}`);

        // Clear stale cache remnants
        await Promise.all([
          sessionCache.del(CACHE_KEYS.USER_SESSION(userId)),
          sessionCache.del(CACHE_KEYS.TOKEN_ACTIVE(tokenHash)),
        ]).catch(() => {});

        throw new AuthenticationError("Session invalidated");
      }
    }

    logger.info(`[SessionManager.validateMappings] ✅ DB session found and valid`);

    // Enforce inactivity using Redis-tracked last_activity when available
    const { getSessionConfig } = await import("../../config/sessionConfig.js");
    const roleConfig = getSessionConfig(userRole);

    logger.info(`[SessionManager.validateMappings] Inactivity check - Role: ${userRole}, Timeout: ${roleConfig.inactivityTimeout}s`);

    let lastActivityMs: number | null = null;
    try {
      const redisLast = await sessionCache.get(CACHE_KEYS.LAST_ACTIVITY(tokenHash));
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

      // Check inactivity even when using DB fallback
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
        sessionCache.del(CACHE_KEYS.USER_SESSION(userId)),
        sessionCache.del(CACHE_KEYS.TOKEN_ACTIVE(tokenHash)),
        sessionCache.del(CACHE_KEYS.LAST_ACTIVITY(tokenHash)),
      ]).catch(() => {});
      throw new AuthenticationError("Session expired due to inactivity");
    }

    // Session is valid → restore cache mappings with proper TTL
    await Promise.all([
      sessionCache.set(CACHE_KEYS.USER_SESSION(userId), tokenHash, roleConfig.accessTokenTTL),
      sessionCache.set(CACHE_KEYS.TOKEN_ACTIVE(tokenHash), String(userId), roleConfig.accessTokenTTL),
      sessionCache.set(CACHE_KEYS.LAST_ACTIVITY(tokenHash), Date.now(), roleConfig.inactivityTimeout + 60), // +1min buffer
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
        sessionCache.del(CACHE_KEYS.USER_SESSION(userId)),
        sessionCache.del(CACHE_KEYS.TOKEN_ACTIVE(tokenHash)),
      ]).catch(() => {});
      try {
        const { cache } = await import("../../services/cache.js");
        await cache.clearPattern(`session:user_refresh:${userId}:*`);
      } catch {}
      throw new AuthenticationError("Session invalidated");
    }

    const expiresAt = session.expires_at ? new Date(session.expires_at) : null;
    if (expiresAt && expiresAt.getTime() <= now.getTime()) {
      // Deactivate and clear caches
      await Session.update({ is_active: false }, { where: { id: session.id } });
      await Promise.all([
        sessionCache.del(CACHE_KEYS.USER_SESSION(userId)),
        sessionCache.del(CACHE_KEYS.TOKEN_ACTIVE(tokenHash)),
      ]).catch(() => {});
      try {
        const { cache } = await import("../../services/cache.js");
        await cache.clearPattern(`session:user_refresh:${userId}:*`);
      } catch {}
      throw new AuthenticationError("Session expired due to absolute timeout");
    }
  } catch (err: any) {
    if (err instanceof AuthenticationError) throw err;
    // Fail safe: do not allow potentially over-extended sessions when DB errors
    throw new AuthenticationError("Authentication failed");
  }
}
