/**
 * Activity Tracker
 * Handles session activity tracking with sliding window expiration.
 */

import { sessionCache } from "../../modules/auth/services/session/config.js";
import { AuthenticationError } from "../../utils/standardErrors.js";
import logger from "../../config/logger.js";
import { config } from "../../config/index.js";
import { CACHE_KEYS } from "./types.js";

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
        const redisLast = await sessionCache.get(CACHE_KEYS.LAST_ACTIVITY(tokenHash));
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
          sessionCache.del(CACHE_KEYS.USER_SESSION(user.id)),
          sessionCache.del(CACHE_KEYS.TOKEN_ACTIVE(tokenHash)),
          sessionCache.del(CACHE_KEYS.LAST_ACTIVITY(tokenHash)),
        ]);

        // Clear all refresh keys for this user (pattern)
        try {
          const { cache } = await import("../../services/cache.js");
          await cache.clearPattern(`session:user_refresh:${user.id}:*`);
        } catch {}

        throw new AuthenticationError("Session expired due to inactivity");
      }

      // User is active - extend cache TTL (sliding window)
      await Promise.all([
        sessionCache.set(CACHE_KEYS.USER_SESSION(user.id), tokenHash, roleConfig.accessTokenTTL),
        sessionCache.set(CACHE_KEYS.TOKEN_ACTIVE(tokenHash), String(user.id), roleConfig.accessTokenTTL),
        // Track last activity in Redis with inactivity timeout TTL + buffer to enable sliding window
        sessionCache.set(CACHE_KEYS.LAST_ACTIVITY(tokenHash), Date.now(), roleConfig.inactivityTimeout + 60), // +1min buffer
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
