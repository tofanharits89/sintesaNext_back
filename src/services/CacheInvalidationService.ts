import { cacheInvalidation } from "../middleware/cacheMiddleware.js";
import logger from "../config/logger.js";

/**
 * Cache Invalidation Service - Handles cache invalidation operations
 * Extracted from the over-complex cache routes
 */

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

export class CacheInvalidationService {
  /**
   * Invalidate cache by pattern
   */
  static invalidateByPattern(pattern: string, cacheType: string = 'all'): InvalidationResult {
    try {
      const invalidatedCount = cacheInvalidation.invalidateByPattern(pattern, cacheType as any);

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
    } catch (error) {
      logger.error("Error invalidating cache by pattern:", error);
      throw new Error(`Failed to invalidate cache: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Invalidate user-specific cache
   */
  static invalidateUserCache(userId: string): UserInvalidationResult {
    try {
      const invalidatedCount = cacheInvalidation.invalidateUserCache(userId);

      logger.info("User cache invalidation performed", {
        targetUserId: userId,
        invalidatedCount
      });

      return {
        userId,
        invalidatedCount
      };
    } catch (error) {
      logger.error("Error invalidating user cache:", error);
      throw new Error(`Failed to invalidate user cache: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Invalidate dashboard cache
   */
  static invalidateDashboardCache(): CacheTypeInvalidationResult {
    try {
      const invalidatedCount = cacheInvalidation.invalidateDashboardCache();

      logger.info("Dashboard cache invalidation performed", {
        invalidatedCount
      });

      return {
        cacheType: 'dashboard',
        invalidatedCount
      };
    } catch (error) {
      logger.error("Error invalidating dashboard cache:", error);
      throw new Error(`Failed to invalidate dashboard cache: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Invalidate financial cache
   */
  static invalidateFinancialCache(): CacheTypeInvalidationResult {
    try {
      const invalidatedCount = cacheInvalidation.invalidateFinancialCache();

      logger.info("Financial cache invalidation performed", {
        invalidatedCount
      });

      return {
        cacheType: 'financial',
        invalidatedCount
      };
    } catch (error) {
      logger.error("Error invalidating financial cache:", error);
      throw new Error(`Failed to invalidate financial cache: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Invalidate messaging cache
   */
  static invalidateMessagingCache(conversationId?: string): InvalidationResult & { conversationId?: string } {
    try {
      const invalidatedCount = cacheInvalidation.invalidateMessagingCache(conversationId);

      logger.info("Messaging cache invalidation performed", {
        conversationId,
        invalidatedCount
      });

      return {
        pattern: conversationId ? `conversation:${conversationId}` : 'messaging:*',
        cacheType: 'messaging',
        invalidatedCount,
        conversationId
      };
    } catch (error) {
      logger.error("Error invalidating messaging cache:", error);
      throw new Error(`Failed to invalidate messaging cache: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Invalidate multiple cache types
   */
  static invalidateMultipleTypes(cacheTypes: string[]): CacheTypeInvalidationResult[] {
    const results: CacheTypeInvalidationResult[] = [];

    for (const cacheType of cacheTypes) {
      try {
        switch (cacheType) {
          case 'dashboard':
            results.push(this.invalidateDashboardCache());
            break;
          case 'financial':
            results.push(this.invalidateFinancialCache());
            break;
          case 'messaging':
            results.push(this.invalidateMessagingCache());
            break;
          default:
            logger.warn(`Unknown cache type: ${cacheType}`);
        }
      } catch (error) {
        logger.error(`Failed to invalidate ${cacheType} cache:`, error);
        results.push({
          cacheType,
          invalidatedCount: 0
        });
      }
    }

    return results;
  }

  /**
   * Bulk invalidate user caches
   */
  static bulkInvalidateUserCaches(userIds: string[]): UserInvalidationResult[] {
    const results: UserInvalidationResult[] = [];

    for (const userId of userIds) {
      try {
        results.push(this.invalidateUserCache(userId));
      } catch (error) {
        logger.error(`Failed to invalidate cache for user ${userId}:`, error);
        results.push({
          userId,
          invalidatedCount: 0
        });
      }
    }

    return results;
  }

  /**
   * Validate invalidation pattern
   */
  static validateInvalidationPattern(pattern: string): { isValid: boolean; error?: string } {
    if (!pattern || typeof pattern !== 'string') {
      return { isValid: false, error: 'Pattern must be a non-empty string' };
    }

    if (pattern.length > 1000) {
      return { isValid: false, error: 'Pattern too long (max 1000 characters)' };
    }

    // Check for potentially dangerous patterns
    const dangerousPatterns = [
      '.*', // Too broad wildcard
      '\\*', // Escaped wildcard
      '\\?', // Escaped single character wildcard
    ];

    for (const dangerousPattern of dangerousPatterns) {
      if (pattern.includes(dangerousPattern)) {
        return {
          isValid: false,
          error: `Pattern contains potentially dangerous sequence: ${dangerousPattern}`
        };
      }
    }

    return { isValid: true };
  }
}