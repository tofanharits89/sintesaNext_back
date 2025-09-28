/**
 * Login Management Module
 */

import { Session } from "../../models/index.js";
import logger from "../../config/logger.js";
import { sessionCache, authCache } from "./config.js";
import { CacheManager } from "./cacheManager.js";
import { SocketManager } from "./socketManager.js";

export class LoginManager {
  static async executeLoginCacheInvalidationWorkflow(userId: string, sessionInfo?: any): Promise<void> {
    // TEMPORARILY DISABLED: Cache invalidation workflow causing login timeouts
    logger.debug(`Login cache invalidation workflow skipped for user: ${userId} (temporarily disabled to fix login issues)`);
    
    // TODO: Re-enable and fix the timeout issues
    // The workflow was causing frontend cache invalidation timeouts that block login
    return Promise.resolve();
  }

  static async resetAuthenticationState(userId: string, newSessionId?: string): Promise<void> {
    try {
      logger.debug(`Starting authentication state reset for user: ${userId}`);

      // Only clear temporary authentication data, not active session caches
      const tempAuthKeys = [
        `temp:auth:${userId}`,
        `pending:auth:${userId}`,
        `switch:auth:${userId}`,
        `bypass:user:${userId}`,
        `bypass:token:${userId}`
      ];

      tempAuthKeys.forEach(key => {
        sessionCache.del(key);
        authCache.del(key);
      });

      // Don't clear session state for new sessions to prevent immediate invalidation
      if (newSessionId) {
        logger.debug(`Preserving session state for new session: ${newSessionId}`);
      }

      logger.debug(`Authentication state reset completed for user: ${userId}`);

    } catch (error: any) {
      logger.error(`Error resetting authentication state for user ${userId}: ${error.message}`);
      throw error;
    }
  }

  static async clearResidualUserCaches(userId: string): Promise<void> {
    try {
      let deletedCount = 0;

      // Only clear temporary/bypass cache entries, not active session data
      const tempPatterns = [
        `temp:${userId}`,
        `bypass:user:${userId}`,
        `bypass:token:${userId}`,
        `pending:${userId}`,
        `switch:${userId}`
      ];

      const sessionKeys = sessionCache.keys();
      const authKeys = authCache.keys();

      sessionKeys.forEach(key => {
        if (tempPatterns.some(pattern => key.includes(pattern))) {
          sessionCache.del(key);
          deletedCount++;
        }
      });

      authKeys.forEach(key => {
        if (tempPatterns.some(pattern => key.includes(pattern))) {
          authCache.del(key);
          deletedCount++;
        }
      });

      CacheManager.updateStats('deletes', deletedCount);

      if (deletedCount > 0) {
        logger.debug(`Cleared ${deletedCount} temporary cache entries for user: ${userId}`);
      }

    } catch (error: any) {
      logger.error(`Error clearing residual user caches for user ${userId}: ${error.message}`);
      throw error;
    }
  }

  static async clearUserCachesForLogin(userId: string): Promise<void> {
    try {
      logger.debug(`Starting pre-login cache clearing for user: ${userId}`);

      // Only clear inactive/expired sessions, preserve active ones to prevent race conditions
      const expiredSessions = await Session.findAll({
        where: { 
          user_id: userId,
          is_active: false // Only clear caches for inactive sessions
        },
        attributes: ['id', 'token_hash', 'refresh_token_hash']
      });

      let deletedCount = 0;

      // Clear cache only for expired/inactive sessions
      for (const session of expiredSessions) {
        const keys = CacheManager.generateCacheKeys(
          session.token_hash || undefined,
          session.refresh_token_hash || undefined,
          userId
        );

        // Clear cache entries for inactive sessions only
        if (keys.sessionKey) {
          sessionCache.del(keys.sessionKey);
          deletedCount++;
        }
        if (keys.authKey) {
          authCache.del(keys.authKey);
          deletedCount++;
        }
        if (keys.refreshKey) {
          sessionCache.del(keys.refreshKey);
          deletedCount++;
        }
      }

      // Clear only temporary/bypass cache entries, not active session caches
      const tempKeys = [
        `temp:${userId}`,
        `bypass:user:${userId}`,
        `pending:${userId}`
      ];

      tempKeys.forEach(key => {
        if (sessionCache.has(key)) {
          sessionCache.del(key);
          deletedCount++;
        }
        if (authCache.has(key)) {
          authCache.del(key);
          deletedCount++;
        }
      });

      CacheManager.updateStats('deletes', deletedCount);

      logger.info(`Pre-login cache clearing completed for user ${userId}: ${deletedCount} entries cleared`);

    } catch (error: any) {
      logger.error(`Error clearing user caches for login (user ${userId}): ${error.message}`);
      throw error;
    }
  }
}