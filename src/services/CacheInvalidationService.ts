/**
 * Simplified Cache Invalidation Service
 * Maintains compatibility with frontend expectations while being simple
 */

import { cache } from './cache.js';
import logger from '../config/logger.js';

export interface InvalidationResult {
  pattern: string;
  cacheType: string;
  invalidatedCount: number;
}

export interface UserInvalidationResult {
  userId: string;
  invalidatedCount: number;
}

export interface CacheTypeInvalidationResult {
  cacheType: string;
  invalidatedCount: number;
}

/**
 * Simplified Cache Invalidation Service
 */
export class CacheInvalidationService {
  /**
   * Validate invalidation pattern for security
   */
  static validateInvalidationPattern(pattern: string): { isValid: boolean; error?: string } {
    try {
      // Basic validation - prevent dangerous patterns
      if (!pattern || pattern.length < 2) {
        return { isValid: false, error: 'Pattern must be at least 2 characters long' };
      }

      // Prevent patterns that could clear everything accidentally
      if (pattern === '*' || pattern === '**') {
        return { isValid: false, error: 'Pattern too broad - use more specific pattern' };
      }

      // Check for malicious patterns
      const dangerousPatterns = ['../', './', '\\', '|', ';', '$'];
      for (const dangerous of dangerousPatterns) {
        if (pattern.includes(dangerous)) {
          return { isValid: false, error: 'Pattern contains invalid characters' };
        }
      }

      return { isValid: true };
    } catch (error) {
      logger.error('Error validating invalidation pattern:', error);
      return { isValid: false, error: 'Pattern validation failed' };
    }
  }

  /**
   * Invalidate cache by pattern
   */
  static async invalidateByPattern(pattern: string, cacheType: string = 'all'): Promise<InvalidationResult> {
    try {
      const validation = this.validateInvalidationPattern(pattern);
      if (!validation.isValid) {
        throw new Error(validation.error);
      }

      const invalidatedCount = await cache.clearPattern(pattern);

      logger.info("Cache invalidation performed", {
        pattern,
        cacheType,
        invalidatedCount
      });

      return {
        pattern,
        cacheType,
        invalidatedCount
      };
    } catch (error: any) {
      logger.error("Error invalidating cache by pattern:", error);
      throw new Error(`Failed to invalidate cache: ${error.message}`);
    }
  }

  /**
   * Invalidate user-specific cache
   */
  static async invalidateUserCache(userId: string): Promise<UserInvalidationResult> {
    try {
      if (!userId || typeof userId !== 'string') {
        throw new Error('Valid user ID required');
      }

      // User-specific pattern
      const userPattern = `*user*${userId}*`;
      const invalidatedCount = await cache.clearPattern(userPattern);

      logger.info("User cache invalidation performed", {
        targetUserId: userId,
        invalidatedCount
      });

      return {
        userId,
        invalidatedCount
      };
    } catch (error: any) {
      logger.error("Error invalidating user cache:", error);
      throw new Error(`Failed to invalidate user cache: ${error.message}`);
    }
  }

  /**
   * Invalidate dashboard cache
   */
  static async invalidateDashboardCache(): Promise<CacheTypeInvalidationResult> {
    try {
      const dashboardPatterns = [
        'dashboard*',
        'stats*',
        'metrics*',
        'analytics*'
      ];

      let totalInvalidated = 0;
      for (const pattern of dashboardPatterns) {
        totalInvalidated += await cache.clearPattern(pattern);
      }

      logger.info("Dashboard cache invalidation performed", {
        invalidatedCount: totalInvalidated
      });

      return {
        cacheType: 'dashboard',
        invalidatedCount: totalInvalidated
      };
    } catch (error: any) {
      logger.error("Error invalidating dashboard cache:", error);
      throw new Error(`Failed to invalidate dashboard cache: ${error.message}`);
    }
  }

  /**
   * Invalidate financial cache
   */
  static async invalidateFinancialCache(): Promise<CacheTypeInvalidationResult> {
    try {
      const financialPatterns = [
        'financial*',
        'dana*',
        'transfer*',
        'daerah*'
      ];

      let totalInvalidated = 0;
      for (const pattern of financialPatterns) {
        totalInvalidated += await cache.clearPattern(pattern);
      }

      logger.info("Financial cache invalidation performed", {
        invalidatedCount: totalInvalidated
      });

      return {
        cacheType: 'financial',
        invalidatedCount: totalInvalidated
      };
    } catch (error: any) {
      logger.error("Error invalidating financial cache:", error);
      throw new Error(`Failed to invalidate financial cache: ${error.message}`);
    }
  }

  /**
   * Invalidate messaging cache
   */
  static async invalidateMessagingCache(conversationId?: string): Promise<InvalidationResult & { conversationId?: string }> {
    try {
      let pattern: string;
      if (conversationId) {
        pattern = `conversation:${conversationId}*`;
      } else {
        pattern = 'conversation*';
      }

      const invalidatedCount = await cache.clearPattern(pattern);

      logger.info("Messaging cache invalidation performed", {
        conversationId,
        invalidatedCount
      });

      return {
        pattern: conversationId ? `conversation:${conversationId}*` : 'conversation*',
        cacheType: 'messaging',
        invalidatedCount,
        conversationId
      };
    } catch (error: any) {
      logger.error("Error invalidating messaging cache:", error);
      throw new Error(`Failed to invalidate messaging cache: ${error.message}`);
    }
  }

  /**
   * Invalidate multiple cache types
   */
  static async invalidateMultipleTypes(cacheTypes: string[]): Promise<CacheTypeInvalidationResult[]> {
    const results: CacheTypeInvalidationResult[] = [];

    for (const cacheType of cacheTypes) {
      try {
        switch (cacheType) {
          case 'dashboard':
            results.push(await this.invalidateDashboardCache());
            break;
          case 'financial':
            results.push(await this.invalidateFinancialCache());
            break;
          case 'messaging': {
            const result = await this.invalidateMessagingCache();
            results.push({ cacheType: result.cacheType, invalidatedCount: result.invalidatedCount });
            break;
          }
          default:
            logger.warn(`Unknown cache type: ${cacheType}`);
        }
      } catch (error) {
        logger.error(`Error invalidating cache type ${cacheType}:`, error);
        results.push({
          cacheType,
          invalidatedCount: 0
        });
      }
    }

    return results;
  }
}