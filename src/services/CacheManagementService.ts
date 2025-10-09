import { cacheCleanup } from "../middleware/cacheMiddleware.js";
import { triggerCacheWarming } from "../services/cacheWarmingService.js";
import logger from "../config/logger.js";

/**
 * Cache Management Service - Handles cache cleanup and warming operations
 * Extracted from the over-complex cache routes
 */

export interface CleanupResult {
  message: string;
  timestamp: string;
  cleanedCount?: number;
}

export interface WarmingResult {
  message: string;
  stats?: any;
}

export interface CacheManagementResult {
  success: boolean;
  message: string;
  data?: any;
  timestamp?: string;
}

export class CacheManagementService {
  /**
   * Perform cache cleanup
   */
  static performCleanup(): CleanupResult {
    try {
      const cleanedCount = cacheCleanup.performCleanup();

      logger.info("Cache cleanup performed", {
        cleanedCount
      });

      return {
        message: 'Cache cleanup completed',
        timestamp: new Date().toISOString(),
        cleanedCount
      };
    } catch (error) {
      logger.error("Error performing cache cleanup:", error);
      throw new Error(`Failed to perform cache cleanup: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Trigger cache warming
   */
  static async triggerWarming(): Promise<WarmingResult> {
    try {
      const result = await triggerCacheWarming();

      logger.info("Manual cache warming triggered");

      return {
        message: result?.message || 'Cache warming completed',
        stats: result?.stats
      };
    } catch (error) {
      logger.error("Failed to trigger cache warming:", error);
      throw new Error(`Failed to trigger cache warming: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Get cache warming statistics
   */
  static async getWarmingStatistics(): Promise<any> {
    try {
      const { getCacheWarmingStats } = await import("../services/cacheWarmingService.js");
      return getCacheWarmingStats();
    } catch (error) {
      logger.error("Error getting cache warming statistics:", error);
      throw new Error(`Failed to retrieve cache warming statistics: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Perform comprehensive cache maintenance
   */
  static async performMaintenance(): Promise<CacheManagementResult> {
    try {
      const results = [];

      // Perform cleanup
      const cleanupResult = this.performCleanup();
      results.push({
        operation: 'cleanup',
        success: true,
        result: cleanupResult
      });

      // Trigger warming
      try {
        const warmingResult = await this.triggerWarming();
        results.push({
          operation: 'warming',
          success: true,
          result: warmingResult
        });
      } catch (error) {
        results.push({
          operation: 'warming',
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }

      const successfulOperations = results.filter(r => r.success).length;
      const totalOperations = results.length;

      return {
        success: successfulOperations > 0,
        message: `Completed ${successfulOperations}/${totalOperations} maintenance operations`,
        data: {
          operations: results,
          summary: {
            successful: successfulOperations,
            failed: totalOperations - successfulOperations,
            total: totalOperations
          }
        },
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      logger.error("Error performing cache maintenance:", error);
      throw new Error(`Failed to perform cache maintenance: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Get cache status summary
   */
  static getStatusSummary(): any {
    try {
      const stats = cacheCleanup.getStats();
      const warmingStats = this.getWarmingStatistics();

      return {
        cache: {
          totalHits: stats.global.hits,
          totalMisses: stats.global.misses,
          totalErrors: stats.global.errors,
          hitRate: stats.global.hitRate,
          uptime: stats.global.uptime
        },
        warming: warmingStats,
        health: {
          status: stats.global.hitRate > 0.5 ? 'healthy' : 'degraded',
          lastCleanup: new Date().toISOString() // Can be enhanced to track actual cleanup time
        }
      };
    } catch (error) {
      logger.error("Error getting cache status summary:", error);
      throw new Error(`Failed to retrieve cache status: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Validate maintenance operations
   */
  static validateMaintenanceOperations(operations: string[]): { isValid: boolean; allowed: string[]; denied: string[] } {
    const allowedOperations = ['cleanup', 'warming', 'stats', 'health'];
    const allowed = [];
    const denied = [];

    for (const operation of operations) {
      if (allowedOperations.includes(operation)) {
        allowed.push(operation);
      } else {
        denied.push(operation);
      }
    }

    return {
      isValid: denied.length === 0,
      allowed,
      denied
    };
  }

  /**
   * Schedule maintenance operations
   */
  static scheduleMaintenance(operations: string[], delay: number = 0): Promise<CacheManagementResult[]> {
    return new Promise((resolve) => {
      setTimeout(async () => {
        const results: CacheManagementResult[] = [];

        for (const operation of operations) {
          try {
            let result;

            switch (operation) {
              case 'cleanup':
                const cleanupResult = this.performCleanup();
                result = {
                  success: true,
                  message: cleanupResult.message,
                  data: cleanupResult
                };
                break;

              case 'warming':
                result = {
                  success: true,
                  message: 'Cache warming scheduled',
                  data: await this.triggerWarming()
                };
                break;

              default:
                result = {
                  success: false,
                  message: `Unknown operation: ${operation}`
                };
            }

            results.push(result);
          } catch (error) {
            results.push({
              success: false,
              message: `Failed to perform ${operation}: ${error instanceof Error ? error.message : 'Unknown error'}`
            });
          }
        }

        resolve(results);
      }, delay);
    });
  }
}