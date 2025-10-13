/**
 * Simplified Cache Statistics Service
 * Maintains compatibility with frontend expectations while being simple
 */

import { cache } from "./cache.js";
import logger from "../config/logger.js";

export interface CacheStats {
  hits: number;
  misses: number;
  errors: number;
  hitRate: number;
  uptime: number;
}

export interface CacheHealthData {
  status: "healthy" | "degraded" | "critical";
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

/**
 * Simplified Cache Statistics Service
 */
export class CacheStatisticsService {
  /**
   * Get comprehensive cache statistics
   */
  static async getCacheStatistics(): Promise<{
    cacheStats: any;
    global: CacheStats;
    warmingStats: any;
  }> {
    try {
      const stats = await cache.getStats();

      // Mock warming stats for compatibility
      const warmingStats = {
        lastWarming: new Date().toISOString(),
        warmKeys: 0,
        progress: 100,
      };

      return {
        cacheStats: stats, // Direct stats since CacheStats doesn't have caches property
        global: stats, // Direct stats since CacheStats doesn't have global property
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
  static async getCacheHealth(): Promise<CacheHealthData> {
    try {
      const stats = await cache.getStats();

      const hitRate = stats?.hitRate || 0;
      const totalKeys = stats?.keyCount || 0;
      const status = hitRate < 0.5 ? "degraded" : "healthy";

      return {
        status,
        hitRate,
        totalKeys,
        cacheTypes: ["main"],
      };
    } catch (error) {
      logger.error("Error getting cache health:", error);
      throw new Error("Failed to retrieve cache health status");
    }
  }

  /**
   * Get performance metrics for dashboard
   */
  static async getPerformanceMetrics(): Promise<PerformanceMetrics> {
    try {
      const cacheStats = await cache.getStats();
      const metrics = cache.getPerformanceMetrics();

      // Mock compression stats for compatibility
      const compressionStats = {
        totalCompressed: 0,
        totalUncompressed: 0,
        compressionRatio: 0,
        brotliUsage: 0,
        gzipUsage: 0,
        averageCompressionTime: 0,
      };

      // Mock real-time metrics
      const realtimeStats = {
        activeConnections: 1,
        requestsPerSecond: 10,
        memoryUsage: 25,
        cpuUsage: 8,
      };

      // Calculate health status
      const hitRate = cacheStats?.hitRate || 0;
      const errorRate = cacheStats?.errors || 0;

      let healthStatus = "healthy";
      const issues: string[] = [];

      if (hitRate < 0.5) {
        healthStatus = "warning";
        issues.push("Low cache hit rate");
      }

      if (errorRate > 0.1) {
        healthStatus = "critical";
        issues.push("High error rate");
      }

      if (realtimeStats.memoryUsage > 80) {
        healthStatus = healthStatus === "critical" ? "critical" : "warning";
        issues.push("High memory usage");
      }

      const healthData = {
        status: healthStatus,
        issues,
        uptime: cacheStats?.uptime || Date.now(),
      };

      return {
        cache: cacheStats,
        compression: compressionStats,
        health: healthData,
        realtime: realtimeStats,
        warming: { lastWarming: new Date().toISOString() },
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
      cache.resetStats();
      logger.info("[CacheStatisticsService] Statistics reset by admin");
    } catch (error) {
      logger.error("Error resetting cache statistics:", error);
      throw new Error("Failed to reset cache statistics");
    }
  }
}
