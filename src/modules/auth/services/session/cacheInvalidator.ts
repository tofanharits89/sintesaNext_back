/**
 * Cache Invalidation Module
 */

import { Session, User } from "../../../../models/index.js";
import { sha256Hex } from "../../../../utils/tokenHash.js";
import { Op } from "sequelize";
import logger from "../../../../config/logger.js";
import { sessionCache, authCache } from "./config.js";
import { CacheManager } from "./cacheManager.js";
import { SocketManager } from "./socketManager.js";
import { CacheInvalidationEvent } from "./types.js";
import { getSecurityOptimizedTTL } from "../../../../config/cacheConfig.js";

export class CacheInvalidator {
  static async invalidateCacheOnLogoutEvent(
    userId: string,
    sessionId?: string,
    tokenHash?: string,
  ): Promise<void> {
    try {
      logger.info(`[Cache Invalidation] Starting SYNCHRONOUS cache invalidation for logout`, {
        userId,
        sessionId,
        tokenHash: tokenHash ? tokenHash.substring(0, 8) + "..." : undefined,
      });

      const invalidationOperations = [];

      // Step 1: Clear specific session caches if token hash is provided
      if (tokenHash) {
        const keys = CacheManager.generateCacheKeys(tokenHash, undefined, userId);

        // Operation 1: Mark session as inactive before deletion
        invalidationOperations.push(
          new Promise<void>((resolve) => {
            const sessionExists = sessionCache.has(keys.sessionKey);
            if (sessionExists) {
              const cachedSession = sessionCache.get<any>(keys.sessionKey);
              if (cachedSession) {
                cachedSession.is_active = false;
                sessionCache.set(keys.sessionKey, cachedSession, 1); // 1 second TTL
                logger.debug(`[Cache Invalidation] Marked cached session as inactive`);
              }
            }
            resolve();
          }),
        );

        // Operation 2: Delete from session cache
        invalidationOperations.push(
          new Promise<void>((resolve) => {
            const sessionDeleted = sessionCache.del(keys.sessionKey);
            logger.debug(`[Cache Invalidation] Session cache deletion: ${sessionDeleted}`);
            resolve();
          }),
        );

        // Operation 3: Delete from auth cache
        invalidationOperations.push(
          new Promise<void>((resolve) => {
            const authDeleted = authCache.del(keys.authKey);
            logger.debug(`[Cache Invalidation] Auth cache deletion: ${authDeleted}`);
            resolve();
          }),
        );

        // Operation 4: Verify deletion was successful
        invalidationOperations.push(
          new Promise<void>((resolve) => {
            const sessionStillExists = sessionCache.has(keys.sessionKey);
            const authStillExists = authCache.has(keys.authKey);

            if (sessionStillExists || authStillExists) {
              logger.warn(`[Cache Invalidation] Cache entries still exist after deletion`, {
                sessionStillExists,
                authStillExists,
              });
              // Force delete again
              sessionCache.del(keys.sessionKey);
              authCache.del(keys.authKey);
            }
            resolve();
          }),
        );
      }

      // Step 2: Set cache bypass entries (this is critical)
      if (tokenHash) {
        invalidationOperations.push(
          this.setCacheBypassForLogout(userId, tokenHash).catch((error) => {
            logger.error(`[Cache Invalidation] Bypass setup failed: ${error.message}`);
            throw error;
          }),
        );
      }

      // Step 3: Clear all user-related cache entries (non-blocking for performance)
      invalidationOperations.push(
        this.invalidateUserCaches(userId).catch((error) => {
          logger.warn(`[Cache Invalidation] User cache invalidation failed: ${error.message}`);
          // Don't fail the operation for this
        }),
      );

      // CRITICAL FIX: Wait for all critical cache operations to complete
      const results = await Promise.allSettled(invalidationOperations);

      // Check if any critical operations failed
      const criticalFailures = results.filter((result, index) => {
        // Only consider operations 0-4 as critical (bypass setup and specific cache deletion)
        if (index <= 4) {
          return result.status === "rejected";
        }
        return false;
      });

      if (criticalFailures.length > 0) {
        logger.error(`[Cache Invalidation] Critical cache operations failed`, {
          failures: criticalFailures.length,
          userId,
        });
        throw new Error("Critical cache invalidation operations failed");
      }

      // Step 4: Notify frontend (non-blocking)
      if (tokenHash) {
        setImmediate(() => {
          SocketManager.notifyFrontendCacheInvalidation(tokenHash, userId, "logout").catch(
            (error) => {
              logger.warn(`[Cache Invalidation] Frontend notification failed: ${error.message}`);
            },
          );
        });
      }

      logger.info(`[Cache Invalidation] SYNCHRONOUS cache invalidation completed successfully`, {
        userId,
      });
    } catch (error: any) {
      logger.error(`[Cache Invalidation] Cache invalidation failed for logout: ${error.message}`, {
        userId,
        sessionId,
        error: error.message,
      });
      throw error;
    }
  }

  static async setCacheBypassForLogout(userId: string, tokenHash?: string): Promise<void> {
    try {
      // REDUCED TTL: Only block old tokens for 30 seconds instead of 120
      // This prevents blocking new logins while still catching immediate reuse attempts
      const bypassTTL = 30; // Reduced from 120 to 30 seconds
      const bypassExpiration = Date.now() + bypassTTL * 1000;

      // IMPORTANT: NEVER set user-level bypass for logout - it blocks new logins!
      // ONLY set token-specific bypass to prevent old tokens from being accepted
      if (tokenHash) {
        const tokenBypassKey = `bypass:token:${tokenHash}`;

        // CRITICAL FIX: Set bypass with verification
        sessionCache.set(
          tokenBypassKey,
          {
            bypassed: true,
            reason: "logout_event",
            exp: bypassExpiration,
            userId, // Track user for debugging
            timestamp: new Date().toISOString(),
          },
          bypassTTL,
        );

        // CRITICAL FIX: Verify bypass was actually set
        const verifyBypass = sessionCache.get(tokenBypassKey) as any;
        if (!verifyBypass || !verifyBypass.bypassed) {
          logger.error(`[Cache Bypass] Failed to set bypass flag`, {
            userId,
            tokenHash: tokenHash.substring(0, 8) + "...",
            key: tokenBypassKey,
          });
          throw new Error("Cache bypass verification failed");
        }

        logger.info(`[Cache Bypass] Successfully set and verified bypass for logout`, {
          userId,
          tokenHash: tokenHash.substring(0, 8) + "...",
          bypassTTL,
          exp: new Date(bypassExpiration).toISOString(),
        });
      } else {
        logger.debug(`No token hash provided for logout bypass, skipping bypass flag`, {
          userId,
        });
      }
    } catch (error: any) {
      logger.error(`Error setting cache bypass for logout: ${error.message}`);
      throw error; // Re-throw to make caller aware of failure
    }
  }

  static shouldBypassCacheForUser(userId: string, tokenHash?: string): boolean {
    try {
      // CRITICAL: Do NOT check user-level bypass for authentication!
      // User-level bypass would prevent the same user from logging in again
      // which causes redirect loops when switching devices

      // ONLY check token-specific bypass to block old invalidated tokens
      if (tokenHash) {
        const tokenBypassKey = `bypass:token:${tokenHash}`;
        const tokenBypass = sessionCache.get(tokenBypassKey) as any;

        if (tokenBypass && tokenBypass.exp > Date.now()) {
          logger.debug(`Token-specific bypass active for token hash`, {
            tokenHash: tokenHash.substring(0, 8) + "...",
            reason: tokenBypass.reason,
          });
          return true;
        }
      }

      return false;
    } catch (error: any) {
      logger.error(`Error checking cache bypass: ${error.message}`);
      return false; // Default to not bypassing on error
    }
  }

  static async invalidateUserCaches(userId: string): Promise<void> {
    const startTime = Date.now();

    try {
      logger.debug(`Starting comprehensive cache invalidation for user: ${userId}`);

      // Get all active sessions for the user to clear their caches
      const userSessions = await Session.findAll({
        where: {
          user_id: userId,
          is_active: true,
        },
        attributes: ["id", "token_hash", "refresh_token_hash"],
      });

      let deletedCount = 0;
      const clearedKeys: string[] = [];

      // Clear cache for each session
      for (const session of userSessions) {
        const keys = CacheManager.generateCacheKeys(
          session.token_hash || undefined,
          session.refresh_token_hash || undefined,
          userId,
        );

        // Clear session cache entries
        if (keys.sessionKey) {
          sessionCache.del(keys.sessionKey);
          clearedKeys.push(keys.sessionKey);
          deletedCount++;
        }
        if (keys.authKey) {
          authCache.del(keys.authKey);
          clearedKeys.push(keys.authKey);
          deletedCount++;
        }
        if (keys.refreshKey) {
          sessionCache.del(keys.refreshKey);
          clearedKeys.push(keys.refreshKey);
          deletedCount++;
        }
      }

      // Clear any user-specific cache entries
      const userKey = CacheManager.generateCacheKeys(undefined, undefined, userId).userKey;
      if (userKey) {
        sessionCache.del(userKey);
        authCache.del(userKey);
        clearedKeys.push(userKey);
        deletedCount += 2;
      }

      // Clear any cache entries that might use user ID patterns
      const sessionKeys = sessionCache.keys();
      const authKeys = authCache.keys();

      // Clear session cache entries containing user ID
      sessionKeys.forEach((key) => {
        if (key.includes(userId)) {
          sessionCache.del(key);
          clearedKeys.push(key);
          deletedCount++;
        }
      });

      // Clear auth cache entries containing user ID
      authKeys.forEach((key) => {
        if (key.includes(userId)) {
          authCache.del(key);
          clearedKeys.push(key);
          deletedCount++;
        }
      });

      CacheManager.updateStats("deletes", deletedCount);

      // Log comprehensive cache invalidation audit entry
      CacheManager.addAuditEntry({
        operation: "invalidate",
        cacheType: "both",
        userId,
        success: true,
        duration: Date.now() - startTime,
        metadata: {
          deletedCount,
          sessionsProcessed: userSessions.length,
          clearedKeys: clearedKeys.slice(0, 10), // Log first 10 keys to avoid spam
          totalKeys: clearedKeys.length,
        },
      });

      CacheManager.trackPerformance("invalidate", startTime, true);
      logger.info(
        `User cache invalidation completed for user ${userId}: ${deletedCount} entries cleared`,
      );

      // Batch notify frontend cache invalidation for all user sessions
      if (userSessions.length > 0) {
        // Use a single wildcard invalidation instead of individual calls
        await SocketManager.notifyFrontendCacheInvalidation("*", userId, "logout");
        logger.debug(
          `Batched frontend cache invalidation for ${userSessions.length} user sessions during user cache invalidation`,
        );
      }

      // Log cache invalidation event
      const event: CacheInvalidationEvent = {
        type: "logout",
        userId,
        timestamp: new Date().toISOString(),
      };
      logger.info(`Cache invalidation event completed`, {
        event,
        performance: {
          duration: Date.now() - startTime,
          entriesCleared: deletedCount,
          sessionsProcessed: userSessions.length,
        },
      });
    } catch (error: any) {
      // Log cache invalidation error
      CacheManager.addAuditEntry({
        operation: "invalidate",
        cacheType: "both",
        userId,
        success: false,
        duration: Date.now() - startTime,
        metadata: { error: error.message },
      });

      CacheManager.trackPerformance("invalidate", startTime, false);
      logger.error(`Error invalidating user caches for user ${userId}: ${error.message}`, {
        duration: Date.now() - startTime,
      });
      throw error;
    }
  }

  static async invalidateSessionCaches(sessionId: string): Promise<void> {
    try {
      logger.debug(`Starting session cache invalidation for session: ${sessionId}`);

      // Get session details
      const session = await Session.findByPk(sessionId, {
        attributes: ["id", "user_id", "token_hash", "refresh_token_hash"],
      });

      if (!session) {
        logger.warn(`Session not found for cache invalidation: ${sessionId}`);
        return;
      }

      const keys = CacheManager.generateCacheKeys(
        session.token_hash || undefined,
        session.refresh_token_hash || undefined,
        session.user_id,
      );

      let deletedCount = 0;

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

      CacheManager.updateStats("deletes", deletedCount);

      logger.info(
        `Session cache invalidation completed for session ${sessionId}: ${deletedCount} entries cleared`,
      );

      // Log cache invalidation event
      const event: CacheInvalidationEvent = {
        type: "session_expired",
        userId: session.user_id,
        sessionId,
        tokenHash: session.token_hash || undefined,
        timestamp: new Date().toISOString(),
      };
      logger.debug(`Cache invalidation event: ${JSON.stringify(event)}`);
    } catch (error: any) {
      logger.error(`Error invalidating session caches for session ${sessionId}: ${error.message}`);
      throw error;
    }
  }

  static invalidateSessionCache(tokenOrHash?: string, refreshTokenOrHash?: string): void {
    const isHex64 = (s: string): boolean =>
      typeof s === "string" && s.length === 64 && /^[a-f0-9]+$/i.test(s);

    let deletedCount = 0;

    if (tokenOrHash) {
      const tokenHash = isHex64(tokenOrHash) ? tokenOrHash : sha256Hex(tokenOrHash);
      const keys = CacheManager.generateCacheKeys(tokenHash);

      sessionCache.del(keys.sessionKey);
      authCache.del(keys.authKey);
      deletedCount += 2;
    }

    if (refreshTokenOrHash) {
      const refreshHash = isHex64(refreshTokenOrHash)
        ? refreshTokenOrHash
        : sha256Hex(refreshTokenOrHash);
      const keys = CacheManager.generateCacheKeys(undefined, refreshHash);

      sessionCache.del(keys.refreshKey);
      deletedCount++;
    }

    CacheManager.updateStats("deletes", deletedCount);
  }
}
