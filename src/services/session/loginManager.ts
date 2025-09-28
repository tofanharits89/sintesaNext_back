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

      // Step 1: Clear all existing user caches
      await this.clearUserCachesForLogin(userId);

      // Step 2: Disconnect any existing sockets for this user to prevent session inheritance
      try {
        await SocketManager.disconnectUserSockets(userId, "ACCOUNT_SWITCH");
        logger.debug(`Disconnected existing sockets for user: ${userId}`);
      } catch (socketError: any) {
        logger.warn(`Failed to disconnect sockets during login workflow for user ${userId}: ${socketError.message}`);
      }

      // Step 3: Deactivate all existing sessions for this user
      const deactivatedCount = await Session.update(
        { is_active: false },
        { 
          where: { 
            user_id: userId, 
            is_active: true 
          } 
        }
      );
      logger.debug(`Deactivated ${deactivatedCount[0]} existing sessions for user: ${userId}`);

      // Step 4: Clear any residual cache entries that might contain user data
      await this.clearResidualUserCaches(userId);

      // Step 5: Reset authentication state for complete account switching isolation
      await this.resetAuthenticationState(userId);

      // Step 6: Notify frontend to clear all caches for complete isolation
      if (sessionInfo?.frontendUrl) {
        try {
          await SocketManager.notifyFrontendCacheInvalidation("*", userId, "logout");
          logger.debug(`Frontend cache invalidation notified for user: ${userId}`);
        } catch (frontendError: any) {
          logger.warn(`Frontend cache notification failed during login workflow: ${frontendError.message}`);
        }
      }

      logger.info(`Login cache invalidation workflow completed successfully for user: ${userId}`);

    } catch (error: any) {
      logger.error(`Login cache invalidation workflow failed for user ${userId}: ${error.message}`);
      throw error;
    }
  }

  static async resetAuthenticationState(userId: string, newSessionId?: string): Promise<void> {
    try {
      logger.debug(`Starting authentication state reset for user: ${userId}`);

      // Step 1: Clear all authentication-related caches
      await this.clearResidualUserCaches(userId);

      // Step 2: Reset any user-specific authentication flags or states
      // This could include clearing any temporary authentication data
      const userKey = CacheManager.generateCacheKeys(undefined, undefined, userId).userKey;
      if (userKey) {
        sessionCache.del(userKey);
        authCache.del(userKey);
      }

      // Step 3: Clear any session-specific authentication state
      if (newSessionId) {
        // Ensure the new session starts with a clean state
        const sessionStateKey = `session:state:${newSessionId}`;
        sessionCache.del(sessionStateKey);
        authCache.del(sessionStateKey);
      }

      // Step 4: Clear any user-specific temporary authentication data
      const tempAuthKeys = [
        `temp:auth:${userId}`,
        `pending:auth:${userId}`,
        `switch:auth:${userId}`
      ];

      tempAuthKeys.forEach(key => {
        sessionCache.del(key);
        authCache.del(key);
      });

      logger.debug(`Authentication state reset completed for user: ${userId}`);

    } catch (error: any) {
      logger.error(`Error resetting authentication state for user ${userId}: ${error.message}`);
      throw error;
    }
  }

  static async clearResidualUserCaches(userId: string): Promise<void> {
    try {
      let deletedCount = 0;

      // Clear any cache entries with user ID patterns
      const sessionKeys = sessionCache.keys();
      const authKeys = authCache.keys();

      // More comprehensive pattern matching for user-related cache entries
      const userPatterns = [
        userId,
        `user:${userId}`,
        `session:user:${userId}`,
        `auth:user:${userId}`
      ];

      sessionKeys.forEach(key => {
        if (userPatterns.some(pattern => key.includes(pattern))) {
          sessionCache.del(key);
          deletedCount++;
        }
      });

      authKeys.forEach(key => {
        if (userPatterns.some(pattern => key.includes(pattern))) {
          authCache.del(key);
          deletedCount++;
        }
      });

      CacheManager.updateStats('deletes', deletedCount);

      if (deletedCount > 0) {
        logger.debug(`Cleared ${deletedCount} residual cache entries for user: ${userId}`);
      }

    } catch (error: any) {
      logger.error(`Error clearing residual user caches for user ${userId}: ${error.message}`);
      throw error;
    }
  }

  static async clearUserCachesForLogin(userId: string): Promise<void> {
    try {
      logger.debug(`Starting pre-login cache clearing for user: ${userId}`);

      // Get all sessions for the user (both active and inactive) to clear their caches
      const userSessions = await Session.findAll({
        where: { user_id: userId },
        attributes: ['id', 'token_hash', 'refresh_token_hash']
      });

      let deletedCount = 0;

      // Clear cache for each session associated with this user
      for (const session of userSessions) {
        const keys = CacheManager.generateCacheKeys(
          session.token_hash || undefined,
          session.refresh_token_hash || undefined,
          userId
        );

        // Clear all cache entries for this session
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

      // Clear user-specific cache namespace
      const userKey = CacheManager.generateCacheKeys(undefined, undefined, userId).userKey;
      if (userKey) {
        sessionCache.del(userKey);
        authCache.del(userKey);
        deletedCount += 2;
      }

      // Clear any cache entries that might contain user ID patterns (comprehensive cleanup)
      const sessionKeys = sessionCache.keys();
      const authKeys = authCache.keys();
      
      sessionKeys.forEach(key => {
        if (key.includes(userId)) {
          sessionCache.del(key);
          deletedCount++;
        }
      });

      authKeys.forEach(key => {
        if (key.includes(userId)) {
          authCache.del(key);
          deletedCount++;
        }
      });

      CacheManager.updateStats('deletes', deletedCount);

      logger.info(`Pre-login cache clearing completed for user ${userId}: ${deletedCount} entries cleared`);

      // Batch notify frontend cache invalidation for all user sessions
      if (userSessions.length > 0) {
        // Use a single wildcard invalidation instead of individual calls
        await SocketManager.notifyFrontendCacheInvalidation("*", userId, 'logout');
        logger.debug(`Batched frontend cache invalidation for ${userSessions.length} user sessions`);
      }

    } catch (error: any) {
      logger.error(`Error clearing user caches for login (user ${userId}): ${error.message}`);
      throw error;
    }
  }
}