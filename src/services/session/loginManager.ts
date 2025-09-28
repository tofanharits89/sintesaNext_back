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
    try {
      logger.info(`Starting login cache invalidation workflow for user: ${userId}`);

      // Step 1: Clear all existing user caches (but don't deactivate sessions yet)
      await this.clearUserCachesForLogin(userId);

      // Step 2: Only disconnect sockets if this is an actual account switch
      // Check if user has multiple active sessions to determine if this is a switch
      const activeSessions = await Session.count({
        where: { 
          user_id: userId, 
          is_active: true 
        }
      });

      // Only treat as account switch if user has multiple active sessions
      if (activeSessions > 1) {
        try {
          await SocketManager.disconnectUserSockets(userId, "ACCOUNT_SWITCH");
          logger.debug(`Disconnected existing sockets for account switch: ${userId}`);
        } catch (socketError: any) {
          logger.warn(`Failed to disconnect sockets during account switch for user ${userId}: ${socketError.message}`);
        }

        // Deactivate old sessions only for account switches
        const deactivatedCount = await Session.update(
          { is_active: false },
          { 
            where: { 
              user_id: userId, 
              is_active: true 
            } 
          }
        );
        logger.debug(`Deactivated ${deactivatedCount[0]} existing sessions for account switch: ${userId}`);
      } else {
        logger.debug(`Single session login detected for user: ${userId}, preserving session continuity`);
      }

      // Step 3: Clear any residual cache entries that might contain user data
      await this.clearResidualUserCaches(userId);

      // Step 4: Notify frontend to clear caches (with timeout protection)
      if (sessionInfo?.frontendUrl) {
        // Use setTimeout to prevent blocking login process
        setTimeout(async () => {
          try {
            await SocketManager.notifyFrontendCacheInvalidation("*", userId, "logout");
            logger.debug(`Frontend cache invalidation notified for user: ${userId}`);
          } catch (frontendError: any) {
            logger.warn(`Frontend cache notification failed during login workflow: ${frontendError.message}`);
          }
        }, 100); // 100ms delay to not block login
      }

      logger.info(`Login cache invalidation workflow completed for user: ${userId}`);

    } catch (error: any) {
      logger.error(`Login cache invalidation workflow failed for user ${userId}: ${error.message}`);
      throw error;
    }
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