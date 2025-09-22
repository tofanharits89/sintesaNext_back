/**
 * Cache Management API Routes
 * Provides endpoints for cache monitoring, statistics, and management
 */

import express, { Request, Response } from 'express';
import { cacheInvalidation, cacheCleanup } from '../middleware/cacheMiddleware.js';
import { getCacheWarmingStats, triggerCacheWarming } from '../services/cacheWarmingService.js';
import { authenticate } from '../middleware/auth.js';
import logger from '../config/logger.js';

// Extend Request interface to include user property
interface AuthenticatedRequest extends Request {
  user?: { id: string; role: string } | null;
}

const router = express.Router();

/**
 * Get cache statistics
 * GET /api/v1/cache/stats
 */
router.get('/stats', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const stats = cacheCleanup.getStats();
    const warmingStats = getCacheWarmingStats();

    return res.json({
      success: true,
      data: {
        cacheStats: stats.caches,
        global: stats.global,
        warmingStats,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    logger.error('Error getting cache stats:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve cache statistics',
      error: error.message,
    });
  }
});

/**
 * Invalidate cache by pattern
 * POST /api/v1/cache/invalidate
 * Body: { pattern: string, cacheType?: string }
 */
router.post('/invalidate', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { pattern, cacheType = 'all' } = req.body;
    
    if (!pattern) {
      return res.status(400).json({
        success: false,
        message: 'Pattern is required for cache invalidation'
      });
    }
    
    const invalidatedCount = cacheInvalidation.invalidateByPattern(pattern, cacheType);

    logger.info(`Cache invalidation requested by user ${req.user?.id ?? 'unknown'}`, {
      pattern,
      cacheType,
      invalidatedCount,
      userId: req.user?.id ?? 'unknown'
    });
    
    res.json({
      success: true,
      message: `Invalidated ${invalidatedCount} cache entries`,
      data: {
        pattern,
        cacheType,
        invalidatedCount
      }
    });
  } catch (error: any) {
    logger.error('Error invalidating cache:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to invalidate cache',
      error: error.message
    });
  }
});

// Pattern-specific invalidation path expected by tests
router.post('/invalidate/pattern', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { pattern } = req.body;
    if (!pattern) {
      return res.status(400).json({ success: false, message: 'Pattern is required' });
    }
    const invalidatedCount = cacheInvalidation.invalidateByPattern(pattern, 'all');
    return res.json({
      success: true,
      data: { invalidatedCount, pattern },
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    logger.error('Error invalidating cache by pattern:', error);
    return res.status(500).json({ success: false, message: 'Failed to invalidate cache by pattern' });
  }
});

/**
 * Invalidate user-specific cache
 * POST /api/v1/cache/invalidate/user/:userId
 */
router.post('/invalidate/user/:userId', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { userId } = req.params;
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }
    
    // Only allow users to invalidate their own cache, or admins to invalidate any
    if (req.user.id !== userId && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions to invalidate user cache'
      });
    }
    
    const invalidatedCount = cacheInvalidation.invalidateUserCache(userId);
    
    logger.info(`User cache invalidation requested`, {
      targetUserId: userId,
      requestedBy: req.user.id,
      invalidatedCount
    });
    
    res.json({
      success: true,
      message: `Invalidated ${invalidatedCount} user cache entries`,
      data: {
        userId,
        invalidatedCount
      }
    });
  } catch (error: any) {
    logger.error('Error invalidating user cache:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to invalidate user cache',
      error: error.message
    });
  }
});

// Body-based variant expected by tests
router.post('/invalidate/user', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { userId } = req.body;
    if (!userId) {
      return res.status(400).json({ success: false, message: 'User ID is required' });
    }
    const invalidatedCount = cacheInvalidation.invalidateUserCache(userId);
    return res.json({ success: true, data: { userId, invalidatedCount } });
  } catch (error: any) {
    logger.error('Error invalidating user cache:', error);
    return res.status(500).json({ success: false, message: 'Failed to invalidate user cache' });
  }
});

/**
 * Invalidate dashboard cache
 * POST /api/v1/cache/invalidate/dashboard
 */
router.post('/invalidate/dashboard', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const invalidatedCount = cacheInvalidation.invalidateDashboardCache();
    
    logger.info(`Dashboard cache invalidation requested by user ${req.user?.id ?? 'unknown'}`, {
      invalidatedCount,
      userId: req.user?.id ?? 'unknown'
    });
    
    res.json({
      success: true,
      message: `Invalidated ${invalidatedCount} dashboard cache entries`,
      data: {
        cacheType: 'dashboard',
        invalidatedCount
      }
    });
  } catch (error: any) {
    logger.error('Error invalidating dashboard cache:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to invalidate dashboard cache',
      error: error.message
    });
  }
});

/**
 * Invalidate financial cache
 * POST /api/v1/cache/invalidate/financial
 */
router.post('/invalidate/financial', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const invalidatedCount = cacheInvalidation.invalidateFinancialCache();
    
    logger.info(`Financial cache invalidation requested by user ${req.user?.id ?? 'unknown'}`, {
      invalidatedCount,
      userId: req.user?.id ?? 'unknown'
    });
    
    res.json({
      success: true,
      message: `Invalidated ${invalidatedCount} financial cache entries`,
      data: {
        cacheType: 'financial',
        invalidatedCount
      }
    });
  } catch (error: any) {
    logger.error('Error invalidating financial cache:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to invalidate financial cache',
      error: error.message
    });
  }
});

/**
 * Invalidate messaging cache
 * POST /api/v1/cache/invalidate/messaging
 * Body: { conversationId?: string }
 */
router.post('/invalidate/messaging', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { conversationId } = req.body;
    
    const invalidatedCount = cacheInvalidation.invalidateMessagingCache(conversationId);
    
    logger.info(`Messaging cache invalidation requested by user ${req.user?.id ?? 'unknown'}`, {
      conversationId,
      invalidatedCount,
      userId: req.user?.id ?? 'unknown'
    });
    
    res.json({
      success: true,
      message: conversationId 
        ? `Invalidated ${invalidatedCount} messaging cache entries for conversation ${conversationId}`
        : `Invalidated ${invalidatedCount} messaging cache entries`,
      data: {
        cacheType: 'messaging',
        conversationId,
        invalidatedCount
      }
    });
  } catch (error: any) {
    logger.error('Error invalidating messaging cache:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to invalidate messaging cache',
      error: error.message
    });
  }
});

/**
 * Perform cache cleanup
 * POST /api/v1/cache/cleanup
 */
router.post('/cleanup', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const cleanedCount = cacheCleanup.performCleanup();
    
    logger.info(`Cache cleanup requested by user ${req.user?.id ?? 'unknown'}`, {
      cleanedCount,
      userId: req.user?.id ?? 'unknown'
    });

    
    res.json({
      success: true,
      data: {
        message: 'Cache cleanup completed',
        timestamp: new Date().toISOString()
      }
    });
  } catch (error: any) {
    logger.error('Error performing cache cleanup:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to perform cache cleanup',
      error: error.message
    });
  }
});

/**
 * Reset cache statistics
 * POST /api/v1/cache/reset-stats
 */
router.post('/reset-stats', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    // Only allow admins to reset stats
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions to reset cache statistics'
      });
    }
    
    cacheCleanup.resetStats();
    
    logger.info(`Cache statistics reset by admin user ${req.user?.id ?? 'unknown'}`, {
      userId: req.user?.id ?? 'unknown'
    });

    
    res.json({
      success: true,
      data: { message: 'Cache statistics reset', timestamp: new Date().toISOString() }
    });
  } catch (error: any) {
    logger.error('Error resetting cache stats:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to reset cache statistics',
      error: error.message
    });
  }
});

/**
 * Manual cache warming trigger
 * POST /api/v1/cache/warm
 */
router.post('/warm', authenticate, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await triggerCacheWarming();
    
    logger.info(`Manual cache warming triggered by user ${req.user?.id ?? 'unknown'}`, {
      userId: req.user?.id ?? 'unknown'
    });
    res.json({
      success: true,
      data: {
        message: result?.message || 'Cache warming completed',
        stats: getCacheWarmingStats()
      }
    });
  } catch (error: any) {
    logger.error('Failed to trigger cache warming:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to trigger cache warming',
      error: error.message
    });
  }
});

/**
 * Get cache warming statistics
 * GET /api/v1/cache/warming-stats
 */
router.get('/warming-stats', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const warmingStats = getCacheWarmingStats();
    
    res.json({
      success: true,
      data: warmingStats
    });
  } catch (error: any) {
    logger.error('Failed to get cache warming stats:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve cache warming statistics',
      error: error.message
    });
  }
});

/**
 * Get performance metrics for dashboard
 * GET /api/v1/cache/performance-metrics
 */
router.get('/performance-metrics', authenticate, (req: AuthenticatedRequest, res: Response) => {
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
    
    res.json({
      success: true,
      data: {
        cache: cacheStats,
        compression: compressionStats,
        health: healthData,
        realtime: realtimeStats,
        warming: warmingStats
      },
      timestamp: new Date().toISOString()
    });
  } catch (error: any) {
    logger.error('Error getting performance metrics:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve performance metrics',
      error: error.message
    });
  }
});

/**
 * Get cache health status
 * GET /api/v1/cache/health
 */
router.get('/health', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const stats = cacheCleanup.getStats();
    const { global, caches } = stats;

    const hitRate = global.hitRate;
    const totalKeys = Object.values(caches).reduce((sum: number, c: any) => sum + c.keys, 0);
    const status = hitRate < 0.5 ? 'degraded' : 'healthy';

    res.json({
      success: true,
      data: {
        status,
        hitRate,
        totalKeys,
        cacheTypes: Object.keys(caches)
      }
    });
  } catch (error: any) {
    logger.error('Error getting cache health:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve cache health status',
      error: error.message
    });
  }
});

export default router;