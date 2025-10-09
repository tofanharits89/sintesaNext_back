import { cacheCleanup } from "../middleware/cacheMiddleware.js";
import { getCacheWarmingStats } from "../services/cacheWarmingService.js";
import logger from "../config/logger.js";

/**
 * Cache Statistics Service - Handles cache monitoring and statistics
 * Extracted from the over-complex cache routes
 */

export interface CacheStats {
  hits: number;
  misses: number;
  errors: number;
  hitRate: number;
  uptime: number;
}

export interface CacheHealthData {
  status: 'healthy' | 'degraded' | 'critical';
  hitRate: number;
  totalKeys: number;
  cacheTypes: string[];
}

export interface PerformanceMetrics {
  cache: any;
  compression: any;
  health: any;
  realtime: any;
  warming: any;
}

export class CacheStatisticsService {
  /**
   * Get comprehensive cache statistics
   */
  static getCacheStatistics(): { cacheStats: any; global: CacheStats; warmingStats: any } {
    try {
      const stats = cacheCleanup.getStats();
      const warmingStats = getCacheWarmingStats();

      return {
        cacheStats: stats.caches,
        global: stats.global,
        warmingStats,
      };
    } catch (error) {
      logger.error("Error getting cache statistics:", error);
      throw new Error("Failed to retrieve cache statistics");
    }
  }

  /**
   * Get cache health status
   */
  static getCacheHealth(): CacheHealthData {
    try {
      const stats = cacheCleanup.getStats();
      const { global, caches } = stats;

      const hitRate = global.hitRate;
      const totalKeys = Object.values(caches).reduce((sum: number, c: any) => sum + c.keys, 0);
      const status = hitRate < 0.5 ? 'degraded' : 'healthy';

      return {
        status,
        hitRate,
        totalKeys,
        cacheTypes: Object.keys(caches)
      };
    } catch (error) {
      logger.error("Error getting cache health:", error);
      throw new Error("Failed to retrieve cache health status");
    }
  }

  /**
   * Get performance metrics for dashboard
   */
  static getPerformanceMetrics(): PerformanceMetrics {
    try {
      const cacheStats = cacheCleanup.getStats();
      const warmingStats = getCacheWarmingStats();

      // Mock compression stats - will be replaced with real Redis compression data
      const compressionStats = {
        totalCompressed: Math.floor(Math.random() * 2000000) + 1000000,
        totalUncompressed: Math.floor(Math.random() * 4000000) + 2000000,
        compressionRatio: 0.45 + Math.random() * 0.3, // 0.45-0.75
        brotliUsage: 0.7 + Math.random() * 0.25, // 70-95%
        gzipUsage: 0.05 + Math.random() * 0.25, // 5-30%
        averageCompressionTime: 8 + Math.random() * 10 // 8-18ms
      };

      // Mock real-time metrics - will be replaced with actual system metrics
      const realtimeStats = {
        activeConnections: Math.floor(Math.random() * 100) + 30,
        requestsPerSecond: Math.floor(Math.random() * 80) + 20,
        memoryUsage: 20 + Math.random() * 60, // 20-80%
        cpuUsage: 5 + Math.random() * 40 // 5-45%
      };

      // Calculate health status
      const { global } = cacheStats;
      const hitRate = global.hitRate;
      const errorRate = global.errors / (global.hits + global.misses + global.errors) || 0;

      let healthStatus = 'healthy';
      const issues: string[] = [];

      if (hitRate < 0.5) {
        healthStatus = 'warning';
        issues.push('Low cache hit rate');
      }

      if (errorRate > 0.1) {
        healthStatus = 'critical';
        issues.push('High error rate');
      }

      if (realtimeStats.memoryUsage > 80) {
        healthStatus = healthStatus === 'critical' ? 'critical' : 'warning';
        issues.push('High memory usage');
      }

      const healthData = {
        status: healthStatus,
        issues,
        uptime: global.uptime
      };

      return {
        cache: cacheStats,
        compression: compressionStats,
        health: healthData,
        realtime: realtimeStats,
        warming: warmingStats
      };
    } catch (error) {
      logger.error("Error getting performance metrics:", error);
      throw new Error("Failed to retrieve performance metrics");
    }
  }

  /**
   * Reset cache statistics (admin only)
   */
  static resetStatistics(): void {
    try {
      cacheCleanup.resetStats();
      logger.info("Cache statistics reset");
    } catch (error) {
      logger.error("Error resetting cache statistics:", error);
      throw new Error("Failed to reset cache statistics");
    }
  }

  /**
   * Get cache warming statistics
   */
  static getWarmingStatistics(): any {
    try {
      return getCacheWarmingStats();
    } catch (error) {
      logger.error("Error getting cache warming statistics:", error);
      throw new Error("Failed to retrieve cache warming statistics");
    }
  }
}