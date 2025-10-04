/**
 * Cache Optimization Service
 */

import { sessionCache, authCache } from '../../../../services/redisCache.js';
import logger from '../../../../config/logger.js';

export class CacheOptimizer {
  /**
   * Selective cache invalidation based on user activity patterns
   */
  static async selectiveInvalidation(userId: string, sessionId?: string): Promise<void> {
    const userPattern = `*:${userId}:*`;
    const sessionPattern = sessionId ? `*:${sessionId}:*` : null;
    
    try {
      // Get keys matching patterns
      const userKeys = await sessionCache.keys();
      const authKeys = await authCache.keys();
      
      const keysToDelete = [
        ...userKeys.filter(key => key.includes(userId)),
        ...authKeys.filter(key => key.includes(userId))
      ];
      
      if (sessionPattern) {
        keysToDelete.push(
          ...userKeys.filter(key => sessionId && key.includes(sessionId)),
          ...authKeys.filter(key => sessionId && key.includes(sessionId))
        );
      }
      
      // Batch delete using pipeline
      if (keysToDelete.length > 0) {
        await sessionCache.delBatch(keysToDelete.filter(key => userKeys.includes(key)));
        await authCache.delBatch(keysToDelete.filter(key => authKeys.includes(key)));
        
        logger.debug(`Selective cache invalidation: ${keysToDelete.length} keys for user ${userId}`);
      }
    } catch (error: any) {
      logger.error(`Selective cache invalidation failed for user ${userId}:`, error.message);
    }
  }

  /**
   * Cache warming for frequently accessed data
   */
  static async warmCache(userId: string, userData: any): Promise<void> {
    try {
      const warmingEntries = [
        { key: `user:${userId}:profile`, value: userData, ttl: 3600 },
        { key: `user:${userId}:permissions`, value: { role: userData.role }, ttl: 1800 },
        { key: `user:${userId}:last_activity`, value: new Date().toISOString(), ttl: 300 }
      ];
      
      await sessionCache.setBatch(warmingEntries);
      logger.debug(`Cache warmed for user ${userId}`);
    } catch (error: any) {
      logger.error(`Cache warming failed for user ${userId}:`, error.message);
    }
  }

  /**
   * Intelligent cache cleanup based on usage patterns
   */
  static async intelligentCleanup(): Promise<void> {
    try {
      const now = Date.now();
      const sessionKeys = await sessionCache.keys();
      const authKeys = await authCache.keys();
      
      // Find stale keys (older than 2 hours for sessions, 1 hour for auth)
      const staleSessionKeys = [];
      const staleAuthKeys = [];
      
      for (const key of sessionKeys) {
        const data = await sessionCache.get(key);
        if (data && data.timestamp && (now - data.timestamp) > 7200000) { // 2 hours
          staleSessionKeys.push(key);
        }
      }
      
      for (const key of authKeys) {
        const data = await authCache.get(key);
        if (data && data.timestamp && (now - data.timestamp) > 3600000) { // 1 hour
          staleAuthKeys.push(key);
        }
      }
      
      // Batch delete stale keys
      if (staleSessionKeys.length > 0) {
        await sessionCache.delBatch(staleSessionKeys);
      }
      if (staleAuthKeys.length > 0) {
        await authCache.delBatch(staleAuthKeys);
      }
      
      logger.info(`Intelligent cleanup: ${staleSessionKeys.length + staleAuthKeys.length} stale keys removed`);
    } catch (error: any) {
      logger.error('Intelligent cache cleanup failed:', error.message);
    }
  }
}