import { Request, Response } from "express";
import { CacheStatisticsService } from "../services/CacheStatisticsService.js";
import { CacheInvalidationService } from "../services/CacheInvalidationService.js";
import { CacheManagementService } from "../services/CacheManagementService.js";
import logger from "../config/logger.js";

/**
 * Simplified Cache Controller - Uses extracted services
 * Updated to work with async services
 */

// Extend Request interface to include user property
interface AuthenticatedRequest extends Request {
  user?: { id: string; role: string } | null;
}

/**
 * Get cache statistics
 * GET /api/v1/cache/stats
 */
export const getCacheStats = async (req: AuthenticatedRequest, res: Response): Promise<Response> => {
  try {
    const result = await CacheStatisticsService.getCacheStatistics();

    return res.json({
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    logger.error("Error getting cache stats:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve cache statistics",
      error: error.message,
    });
  }
};

/**
 * Invalidate cache by pattern
 * POST /api/v1/cache/invalidate
 */
export const invalidateCache = async (req: AuthenticatedRequest, res: Response): Promise<Response> => {
  try {
    const { pattern, cacheType = "all" } = req.body;

    if (!pattern) {
      return res.status(400).json({
        success: false,
        message: "Pattern is required for cache invalidation",
      });
    }

    // Validate pattern
    const validation = CacheInvalidationService.validateInvalidationPattern(pattern);
    if (!validation.isValid) {
      return res.status(400).json({
        success: false,
        message: validation.error,
      });
    }

    const result = await CacheInvalidationService.invalidateByPattern(pattern, cacheType);

    logger.info(`Cache invalidation requested by user ${req.user?.id ?? "unknown"}`, {
      pattern,
      cacheType,
      invalidatedCount: result.invalidatedCount,
      userId: req.user?.id ?? "unknown",
    });

    return res.json({
      success: true,
      message: `Invalidated ${result.invalidatedCount} cache entries`,
      data: result,
    });
  } catch (error: any) {
    logger.error("Error invalidating cache:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to invalidate cache",
      error: error.message,
    });
  }
};

/**
 * Invalidate cache by pattern (alternative endpoint)
 * POST /api/v1/cache/invalidate/pattern
 */
export const invalidateCacheByPattern = async (req: AuthenticatedRequest, res: Response): Promise<Response> => {
  try {
    const { pattern } = req.body;

    if (!pattern) {
      return res.status(400).json({
        success: false,
        message: "Pattern is required",
      });
    }

    const result = await CacheInvalidationService.invalidateByPattern(pattern, "all");

    return res.json({
      success: true,
      data: {
        invalidatedCount: result.invalidatedCount,
        pattern: result.pattern,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    logger.error("Error invalidating cache by pattern:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to invalidate cache by pattern",
    });
  }
};

/**
 * Invalidate user-specific cache
 * POST /api/v1/cache/invalidate/user/:userId
 */
export const invalidateUserCache = async (req: AuthenticatedRequest, res: Response): Promise<Response> => {
  try {
    const { userId } = req.params;

    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    // Only allow users to invalidate their own cache, or admins to invalidate any
    if (req.user.id !== userId && req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Insufficient permissions to invalidate user cache",
      });
    }

    const result = await CacheInvalidationService.invalidateUserCache(userId);

    logger.info("User cache invalidation requested", {
      targetUserId: userId,
      requestedBy: req.user.id,
      invalidatedCount: result.invalidatedCount,
    });

    return res.json({
      success: true,
      message: `Invalidated ${result.invalidatedCount} user cache entries`,
      data: result,
    });
  } catch (error: any) {
    logger.error("Error invalidating user cache:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to invalidate user cache",
      error: error.message,
    });
  }
};

/**
 * Invalidate user cache (body-based endpoint)
 * POST /api/v1/cache/invalidate/user
 */
export const invalidateUserCacheBody = async (req: AuthenticatedRequest, res: Response): Promise<Response> => {
  try {
    const { userId } = req.body;

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "User ID is required",
      });
    }

    const result = await CacheInvalidationService.invalidateUserCache(userId);

    return res.json({
      success: true,
      data: result,
    });
  } catch (error: any) {
    logger.error("Error invalidating user cache:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to invalidate user cache",
      error: error.message,
    });
  }
};

/**
 * Invalidate dashboard cache
 * POST /api/v1/cache/invalidate/dashboard
 */
export const invalidateDashboardCache = async (req: AuthenticatedRequest, res: Response): Promise<Response> => {
  try {
    const result = await CacheInvalidationService.invalidateDashboardCache();

    logger.info(`Dashboard cache invalidation requested by user ${req.user?.id ?? "unknown"}`, {
      invalidatedCount: result.invalidatedCount,
      userId: req.user?.id ?? "unknown",
    });

    return res.json({
      success: true,
      message: `Invalidated ${result.invalidatedCount} dashboard cache entries`,
      data: result,
    });
  } catch (error: any) {
    logger.error("Error invalidating dashboard cache:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to invalidate dashboard cache",
      error: error.message,
    });
  }
};

/**
 * Invalidate financial cache
 * POST /api/v1/cache/invalidate/financial
 */
export const invalidateFinancialCache = async (req: AuthenticatedRequest, res: Response): Promise<Response> => {
  try {
    const result = await CacheInvalidationService.invalidateFinancialCache();

    logger.info(`Financial cache invalidation requested by user ${req.user?.id ?? "unknown"}`, {
      invalidatedCount: result.invalidatedCount,
      userId: req.user?.id ?? "unknown",
    });

    return res.json({
      success: true,
      message: `Invalidated ${result.invalidatedCount} financial cache entries`,
      data: result,
    });
  } catch (error: any) {
    logger.error("Error invalidating financial cache:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to invalidate financial cache",
      error: error.message,
    });
  }
};

/**
 * Invalidate messaging cache
 * POST /api/v1/cache/invalidate/messaging
 */
export const invalidateMessagingCache = async (req: AuthenticatedRequest, res: Response): Promise<Response> => {
  try {
    const { conversationId } = req.body;

    const result = await CacheInvalidationService.invalidateMessagingCache(conversationId);

    logger.info(`Messaging cache invalidation requested by user ${req.user?.id ?? "unknown"}`, {
      conversationId,
      invalidatedCount: result.invalidatedCount,
      userId: req.user?.id ?? "unknown",
    });

    return res.json({
      success: true,
      message: conversationId
        ? `Invalidated ${result.invalidatedCount} messaging cache entries for conversation ${conversationId}`
        : `Invalidated ${result.invalidatedCount} messaging cache entries`,
      data: result,
    });
  } catch (error: any) {
    logger.error("Error invalidating messaging cache:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to invalidate messaging cache",
      error: error.message,
    });
  }
};

/**
 * Perform cache cleanup
 * POST /api/v1/cache/cleanup
 */
export const performCacheCleanup = async (req: AuthenticatedRequest, res: Response): Promise<Response> => {
  try {
    const result = CacheManagementService.performCleanup();

    logger.info(`Cache cleanup requested by user ${req.user?.id ?? "unknown"}`, {
      cleanedCount: result.cleanedCount,
      userId: req.user?.id ?? "unknown",
    });

    return res.json({
      success: true,
      data: {
        message: result.message,
        timestamp: result.timestamp,
      },
    });
  } catch (error: any) {
    logger.error("Error performing cache cleanup:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to perform cache cleanup",
      error: error.message,
    });
  }
};

/**
 * Reset cache statistics
 * POST /api/v1/cache/reset-stats
 */
export const resetCacheStats = async (req: AuthenticatedRequest, res: Response): Promise<Response> => {
  try {
    // Only allow admins to reset stats
    if (!req.user || req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Insufficient permissions to reset cache statistics",
      });
    }

    CacheStatisticsService.resetStatistics();

    logger.info(`Cache statistics reset by admin user ${req.user?.id ?? "unknown"}`, {
      userId: req.user?.id ?? "unknown",
    });

    return res.json({
      success: true,
      data: {
        message: "Cache statistics reset",
        timestamp: new Date().toISOString(),
      },
    });
  } catch (error: any) {
    logger.error("Error resetting cache stats:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to reset cache statistics",
      error: error.message,
    });
  }
};

/**
 * Manual cache warming trigger
 * POST /api/v1/cache/warm
 */
export const triggerCacheWarming = async (req: AuthenticatedRequest, res: Response): Promise<Response> => {
  try {
    const result = await CacheManagementService.triggerWarming();

    logger.info(`Manual cache warming triggered by user ${req.user?.id ?? "unknown"}`, {
      userId: req.user?.id ?? "unknown",
    });

    return res.json({
      success: true,
      data: {
        message: result.message,
        stats: result.stats,
      },
    });
  } catch (error: any) {
    logger.error("Failed to trigger cache warming:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to trigger cache warming",
      error: error.message,
    });
  }
};

/**
 * Get cache warming statistics
 * GET /api/v1/cache/warming-stats
 */
export const getCacheWarmingStats = async (req: AuthenticatedRequest, res: Response): Promise<Response> => {
  try {
    const warmingStats = await CacheManagementService.getWarmingStatistics();

    return res.json({
      success: true,
      data: warmingStats,
    });
  } catch (error: any) {
    logger.error("Failed to get cache warming stats:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve cache warming statistics",
      error: error.message,
    });
  }
};

/**
 * Get performance metrics for dashboard
 * GET /api/v1/cache/performance-metrics
 */
export const getPerformanceMetrics = async (req: AuthenticatedRequest, res: Response): Promise<Response> => {
  try {
    const metrics = await CacheStatisticsService.getPerformanceMetrics();

    return res.json({
      success: true,
      data: metrics,
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    logger.error("Error getting performance metrics:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve performance metrics",
      error: error.message,
    });
  }
};

/**
 * Get cache health status
 * GET /api/v1/cache/health
 */
export const getCacheHealth = async (req: AuthenticatedRequest, res: Response): Promise<Response> => {
  try {
    const health = await CacheStatisticsService.getCacheHealth();

    return res.json({
      success: true,
      data: health,
    });
  } catch (error: any) {
    logger.error("Error getting cache health:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve cache health status",
      error: error.message,
    });
  }
};

export default {
  getCacheStats,
  invalidateCache,
  invalidateCacheByPattern,
  invalidateUserCache,
  invalidateUserCacheBody,
  invalidateDashboardCache,
  invalidateFinancialCache,
  invalidateMessagingCache,
  performCacheCleanup,
  resetCacheStats,
  triggerCacheWarming,
  getCacheWarmingStats,
  getPerformanceMetrics,
  getCacheHealth,
};