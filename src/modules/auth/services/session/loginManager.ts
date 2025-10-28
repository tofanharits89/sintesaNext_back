/**
 * Login Management Module
 */

import { Session } from "../../../../models/index.js";
import logger from "../../../../config/logger.js";
import { sessionCache, authCache } from "./config.js";
import { SimplifiedCacheManager } from "./simplified-cache-manager.js";
import { SocketManager } from "./socketManager.js";
import { prepareCacheInvalidationHeaders } from "../../../../utils/cacheSignature.js";

export class LoginManager {
  static async executeLoginCacheInvalidationWorkflow(
    userId: string,
    sessionInfo?: any,
  ): Promise<void> {
    try {
      const singleSessionEnabled = process.env.AUTH_SINGLE_SESSION === "1";

      if (!singleSessionEnabled) {
        logger.debug(`Single session mode disabled for user: ${userId}`);
        return;
      }

      logger.info(`[Single Session] Starting single session workflow for user: ${userId}`);

      // Step 1: Find all active sessions for this user
      const activeSessions = await Session.findAll({
        where: {
          user_id: userId,
          is_active: true,
        },
        attributes: ["id", "token_hash", "refresh_token_hash", "user_agent", "ip_address"],
      });

      if (activeSessions.length === 0) {
        logger.debug(`[Single Session] No active sessions found for user: ${userId}`);
        return;
      }

      logger.info(
        `[Single Session] Found ${activeSessions.length} active session(s) to deactivate for user: ${userId}`,
      );

      // Step 2: Deactivate all existing sessions
      await Session.update(
        { is_active: false },
        {
          where: {
            user_id: userId,
            is_active: true,
          },
        },
      );

      // Step 3: Invalidate caches for all old sessions (non-blocking)
      const cacheInvalidationPromises = activeSessions.map(async (session) => {
        try {
          const keys = SimplifiedCacheManager.generateCacheKeys(
            session.token_hash || undefined,
            session.refresh_token_hash || undefined,
            userId,
          );

          // Clear session mapping for the user (only removes user → token mapping)
          if (keys.sessionKey) {
            await sessionCache.del(keys.sessionKey);
          }
          // Clear token_active mapping for the old token hash
          if (keys.authKey) {
            await sessionCache.del(keys.authKey);
          }
          // Clear refresh token mapping for this session
          if (keys.refreshKey) {
            await sessionCache.del(keys.refreshKey);
          }

          logger.debug(`[Single Session] Invalidated cache for session: ${session.id}`);
        } catch (error: any) {
          logger.warn(
            `[Single Session] Failed to invalidate cache for session ${session.id}: ${error.message}`,
          );
        }
      });

      // Wait for cache invalidation (with timeout to prevent blocking)
      await Promise.race([
        Promise.allSettled(cacheInvalidationPromises),
        new Promise((resolve) => setTimeout(resolve, 2000)), // 2 second timeout
      ]);

      // Step 4: Disconnect active sockets for old sessions SYNCHRONOUSLY
      // This ensures old device is logged out before new session is fully active
      try {
        await SocketManager.disconnectUserSockets(userId, "LOGGED_IN_ELSEWHERE");
        logger.info(`[Single Session] Disconnected sockets for user: ${userId}`);
      } catch (error: any) {
        logger.warn(
          `[Single Session] Failed to disconnect sockets for user ${userId}: ${error.message}`,
        );
      }

      logger.info(
        `[Single Session] Successfully deactivated ${activeSessions.length} session(s) for user: ${userId}`,
      );

      // Step 5: Call backend invalidate-user-sessions endpoint with proper authentication
      await this.callInternalSessionInvalidation(userId);
    } catch (error: any) {
      logger.error(
        `[Single Session] Error in single session workflow for user ${userId}: ${error.message}`,
      );
      // Don't throw - this should not block the new login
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
        `bypass:token:${userId}`,
      ];

      tempAuthKeys.forEach((key) => {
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
        `switch:${userId}`,
      ];

      const sessionKeys = sessionCache.keys() as string[];
      const authKeys = authCache.keys() as string[];

      sessionKeys.forEach((key: string) => {
        if (tempPatterns.some((pattern: string) => key.includes(pattern))) {
          sessionCache.del(key);
          deletedCount++;
        }
      });

      authKeys.forEach((key: string) => {
        if (tempPatterns.some((pattern: string) => key.includes(pattern))) {
          authCache.del(key);
          deletedCount++;
        }
      });

      // Removed cache stats tracking for simplicity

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
          is_active: false, // Only clear caches for inactive sessions
        },
        attributes: ["id", "token_hash", "refresh_token_hash"],
      });

      let deletedCount = 0;

      // Clear cache only for expired/inactive sessions
      for (const session of expiredSessions) {
        const keys = SimplifiedCacheManager.generateCacheKeys(
          session.token_hash || undefined,
          session.refresh_token_hash || undefined,
          userId,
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
      const tempKeys = [`temp:${userId}`, `bypass:user:${userId}`, `pending:${userId}`];

      for (const key of tempKeys) {
        try {
          if (await sessionCache.has(key)) {
            await sessionCache.del(key);
            deletedCount++;
          }
          if (await authCache.has(key)) {
            await authCache.del(key);
            deletedCount++;
          }
        } catch (error) {
          logger.warn(`Error clearing temporary cache key ${key}:`, error);
        }
      }

      // Removed cache stats tracking for simplicity

      logger.info(
        `Pre-login cache clearing completed for user ${userId}: ${deletedCount} entries cleared`,
      );
    } catch (error: any) {
      logger.error(`Error clearing user caches for login (user ${userId}): ${error.message}`);
      throw error;
    }
  }

  /**
   * Make internal HTTP request to invalidate-user-sessions endpoint with signature authentication
   */
  private static async callInternalSessionInvalidation(userId: string): Promise<void> {
    try {
      // Feature flag: disable by default to avoid dead calls/timeouts
      if (process.env.INTERNAL_SESSION_INVALIDATION_ENABLED !== 'true') {
        return;
      }

      // Get backend URL from environment or use default
      const backendUrl =
        process.env.BACKEND_URL || process.env.API_BASE_URL || "http://localhost:3001";
      const invalidationUrl = `${backendUrl}/api/v1/auth/invalidate-user-sessions/${userId}`;

      // Prepare request payload
      const payload = {
        userId,
        reason: "single_session_login",
        timestamp: new Date().toISOString(),
        source: "LoginManager",
      };

      const bodyData = JSON.stringify(payload);
      const headers = prepareCacheInvalidationHeaders(bodyData);

      logger.debug(
        `[Single Session] Making internal session invalidation call for user: ${userId}`,
      );

      // Make authenticated internal API call
      const response = await fetch(invalidationUrl, {
        method: "POST",
        headers,
        body: bodyData,
        signal: AbortSignal.timeout(3000), // 3 second timeout
      });

      if (!response.ok) {
        const errorText = await response.text();
        logger.warn(
          `[Single Session] Internal session invalidation failed: ${response.status} - ${errorText}`,
        );
        return;
      }

      const result = await response.json();
      if (result.success) {
        logger.info(
          `[Single Session] Internal session invalidation successful for user: ${userId}`,
        );
      } else {
        logger.warn(
          `[Single Session] Internal session invalidation reported failure: ${result.error}`,
        );
      }
    } catch (error: any) {
      // Log error but don't throw to avoid blocking the login flow
      if (error.name === "TimeoutError") {
        logger.warn(`[Single Session] Internal session invalidation timeout for user: ${userId}`);
      } else if (error.name === "TypeError" && error.message.includes("fetch")) {
        logger.warn(
          `[Single Session] Internal session invalidation network error: ${error.message}`,
        );
      } else {
        logger.error(
          `[Single Session] Error in internal session invalidation for user ${userId}: ${error.message}`,
        );
      }
    }
  }
}
