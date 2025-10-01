/**
 * Cache Invalidation Module
 */

import { Session, User } from "../../models/index.js";
import { sha256Hex } from "../../utils/tokenHash.js";
import { Op } from "sequelize";
import logger from "../../config/logger.js";
import { sessionCache, authCache } from "./config.js";
import { CacheManager } from "./cacheManager.js";
import { SocketManager } from "./socketManager.js";
import { CacheInvalidationEvent } from "./types.js";
import { 
  getSecurityOptimizedTTL
} from "../../config/cacheConfig.js";

export class CacheInvalidator {
  static async invalidateCacheOnLogoutEvent(
    userId: string, 
    sessionId?: string, 
    tokenHash?: string
  ): Promise<void> {
    try {
      logger.info(`Implementing dynamic cache expiration for logout event`, {
        userId,
        sessionId,
        tokenHash: tokenHash ? tokenHash.substring(0, 8) + '...' : undefined
      });

      // Step 1: Immediate cache invalidation (TTL = 0)
      const securityContext = { isLogoutEvent: true };
      
      // Clear specific session caches if token hash is provided
      if (tokenHash) {
        const keys = CacheManager.generateCacheKeys(tokenHash, undefined, userId);
        
        logger.info(`[Cache Debug] Clearing cache keys for logout: sessionKey=${keys.sessionKey}, authKey=${keys.authKey}, tokenHash=${tokenHash.substring(0, 8)}...`);
        
        // Check if keys exist before deletion
        const sessionExists = sessionCache.has(keys.sessionKey);
        const authExists = authCache.has(keys.authKey);
        
        logger.info(`[Cache Debug] Cache existence before deletion: sessionExists=${sessionExists}, authExists=${authExists}`);
        
        // If session exists in cache, mark it as inactive before deletion
        if (sessionExists) {
          const cachedSession = sessionCache.get<any>(keys.sessionKey);
          if (cachedSession) {
            cachedSession.is_active = false;
            sessionCache.set(keys.sessionKey, cachedSession, 1); // Set with 1 second TTL to expire quickly
            logger.info(`[Cache Debug] Marked cached session as inactive before deletion`);
          }
        }
        
        // Remove from both caches immediately
        const sessionDeleted = sessionCache.del(keys.sessionKey);
        const authDeleted = authCache.del(keys.authKey);
        
        // Verify deletion worked
        const sessionStillExists = sessionCache.has(keys.sessionKey);
        const authStillExists = authCache.has(keys.authKey);
        
        logger.info(`[Cache Debug] Cache deletion results: sessionDeleted=${sessionDeleted}, authDeleted=${authDeleted}, sessionStillExists=${sessionStillExists}, authStillExists=${authStillExists}`);
        
        // Log immediate invalidation
        CacheManager.addAuditEntry({
          operation: 'invalidate',
          cacheType: 'both',
          key: keys.sessionKey,
          userId,
          sessionId,
          success: true,
          metadata: { 
            reason: 'logout_event', 
            immediate: true,
            ttl: getSecurityOptimizedTTL('critical', securityContext),
            sessionDeleted,
            authDeleted
          }
        });
      } else {
        logger.warn(`[Cache Debug] No token hash provided for logout cache invalidation`, { userId, sessionId });
      }

      // Step 2: Clear all user-related cache entries
      await this.invalidateUserCaches(userId);

      // Step 3: Set cache bypass entries to prevent stale cache hits
      await this.setCacheBypassForLogout(userId, tokenHash);

      // Step 4: Notify frontend for immediate cache clearing
      if (tokenHash) {
        await SocketManager.notifyFrontendCacheInvalidation(tokenHash, userId, 'logout');
      }

      logger.info(`Dynamic cache expiration completed for logout event`, { userId });

    } catch (error: any) {
      logger.error(`Error implementing dynamic cache expiration for logout: ${error.message}`, {
        userId,
        sessionId,
        error: error.message
      });
      throw error;
    }
  }

  static async setCacheBypassForLogout(userId: string, tokenHash?: string): Promise<void> {
    try {
      const bypassTTL = 60; // 60 seconds bypass period
      const bypassExpiration = Date.now() + (bypassTTL * 1000);

      // IMPORTANT: NEVER set user-level bypass for logout - it blocks new logins!
      // ONLY set token-specific bypass to prevent old tokens from being accepted
      if (tokenHash) {
        const tokenBypassKey = `bypass:token:${tokenHash}`;
        sessionCache.set(tokenBypassKey, { 
          bypassed: true, 
          reason: 'logout_event',
          exp: bypassExpiration,
          userId // Track user for debugging
        }, bypassTTL);
        
        logger.debug(`Cache bypass entry set for logout event (token-level only)`, {
          userId,
          tokenHash: tokenHash.substring(0, 8) + '...',
          bypassTTL
        });
      } else {
        logger.debug(`No token hash provided for logout bypass, skipping bypass flag`, {
          userId
        });
      }

    } catch (error: any) {
      logger.error(`Error setting cache bypass for logout: ${error.message}`);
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
            tokenHash: tokenHash.substring(0, 8) + '...',
            reason: tokenBypass.reason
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
          is_active: true
        },
        attributes: ['id', 'token_hash', 'refresh_token_hash']
      });

      let deletedCount = 0;
      const clearedKeys: string[] = [];

      // Clear cache for each session
      for (const session of userSessions) {
        const keys = CacheManager.generateCacheKeys(
          session.token_hash || undefined,
          session.refresh_token_hash || undefined,
          userId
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
      sessionKeys.forEach(key => {
        if (key.includes(userId)) {
          sessionCache.del(key);
          clearedKeys.push(key);
          deletedCount++;
        }
      });

      // Clear auth cache entries containing user ID
      authKeys.forEach(key => {
        if (key.includes(userId)) {
          authCache.del(key);
          clearedKeys.push(key);
          deletedCount++;
        }
      });

      CacheManager.updateStats('deletes', deletedCount);

      // Log comprehensive cache invalidation audit entry
      CacheManager.addAuditEntry({
        operation: 'invalidate',
        cacheType: 'both',
        userId,
        success: true,
        duration: Date.now() - startTime,
        metadata: {
          deletedCount,
          sessionsProcessed: userSessions.length,
          clearedKeys: clearedKeys.slice(0, 10), // Log first 10 keys to avoid spam
          totalKeys: clearedKeys.length
        }
      });

      CacheManager.trackPerformance('invalidate', startTime, true);
      logger.info(`User cache invalidation completed for user ${userId}: ${deletedCount} entries cleared`);

      // Batch notify frontend cache invalidation for all user sessions
      if (userSessions.length > 0) {
        // Use a single wildcard invalidation instead of individual calls
        await SocketManager.notifyFrontendCacheInvalidation("*", userId, 'logout');
        logger.debug(`Batched frontend cache invalidation for ${userSessions.length} user sessions during user cache invalidation`);
      }

      // Log cache invalidation event
      const event: CacheInvalidationEvent = {
        type: 'logout',
        userId,
        timestamp: new Date().toISOString()
      };
      logger.info(`Cache invalidation event completed`, {
        event,
        performance: {
          duration: Date.now() - startTime,
          entriesCleared: deletedCount,
          sessionsProcessed: userSessions.length
        }
      });

    } catch (error: any) {
      // Log cache invalidation error
      CacheManager.addAuditEntry({
        operation: 'invalidate',
        cacheType: 'both',
        userId,
        success: false,
        duration: Date.now() - startTime,
        metadata: { error: error.message }
      });
      
      CacheManager.trackPerformance('invalidate', startTime, false);
      logger.error(`Error invalidating user caches for user ${userId}: ${error.message}`, {
        duration: Date.now() - startTime
      });
      throw error;
    }
  }

  static async invalidateSessionCaches(sessionId: string): Promise<void> {
    try {
      logger.debug(`Starting session cache invalidation for session: ${sessionId}`);

      // Get session details
      const session = await Session.findByPk(sessionId, {
        attributes: ['id', 'user_id', 'token_hash', 'refresh_token_hash']
      });

      if (!session) {
        logger.warn(`Session not found for cache invalidation: ${sessionId}`);
        return;
      }

      const keys = CacheManager.generateCacheKeys(
        session.token_hash || undefined,
        session.refresh_token_hash || undefined,
        session.user_id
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

      CacheManager.updateStats('deletes', deletedCount);

      logger.info(`Session cache invalidation completed for session ${sessionId}: ${deletedCount} entries cleared`);

      // Log cache invalidation event
      const event: CacheInvalidationEvent = {
        type: 'session_expired',
        userId: session.user_id,
        sessionId,
        tokenHash: session.token_hash || undefined,
        timestamp: new Date().toISOString()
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

    CacheManager.updateStats('deletes', deletedCount);
  }
}