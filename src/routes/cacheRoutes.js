/**
 * Cache Management API Routes
 * Provides endpoints for cache monitoring, statistics, and management
 */

import express from 'express'
import { cacheInvalidation, cacheCleanup, cacheStats } from '../middleware/cacheMiddleware.js'
import { getCacheWarmingStats, triggerCacheWarming } from '../services/cacheWarmingService.js'
import { authenticateToken } from '../middleware/authMiddleware.js'
import { logger } from '../config/logger.js'

const router = express.Router()

/**
 * Get cache statistics
 * GET /api/v1/cache/stats
 */
router.get('/stats', authenticateToken, (req, res) => {
  try {
    const stats = cacheCleanup.getStats()
    const warmingStats = getCacheWarmingStats()
    
    res.json({
      success: true,
      data: {
        ...stats,
        warming: warmingStats
      },
      timestamp: new Date().toISOString()
    })
  } catch (error) {
    logger.error('Error getting cache stats:', error)
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve cache statistics',
      error: error.message
    })
  }
})

/**
 * Invalidate cache by pattern
 * POST /api/v1/cache/invalidate
 * Body: { pattern: string, cacheType?: string }
 */
router.post('/invalidate', authenticateToken, (req, res) => {
  try {
    const { pattern, cacheType = 'all' } = req.body
    
    if (!pattern) {
      return res.status(400).json({
        success: false,
        message: 'Pattern is required for cache invalidation'
      })
    }
    
    const invalidatedCount = cacheInvalidation.invalidateByPattern(pattern, cacheType)
    
    logger.info(`Cache invalidation requested by user ${req.user.id}`, {
      pattern,
      cacheType,
      invalidatedCount,
      userId: req.user.id
    })
    
    res.json({
      success: true,
      message: `Invalidated ${invalidatedCount} cache entries`,
      data: {
        pattern,
        cacheType,
        invalidatedCount
      }
    })
  } catch (error) {
    logger.error('Error invalidating cache:', error)
    res.status(500).json({
      success: false,
      message: 'Failed to invalidate cache',
      error: error.message
    })
  }
})

/**
 * Invalidate user-specific cache
 * POST /api/v1/cache/invalidate/user/:userId
 */
router.post('/invalidate/user/:userId', authenticateToken, (req, res) => {
  try {
    const { userId } = req.params
    
    // Only allow users to invalidate their own cache, or admins to invalidate any
    if (req.user.id !== userId && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions to invalidate user cache'
      })
    }
    
    const invalidatedCount = cacheInvalidation.invalidateUserCache(userId)
    
    logger.info(`User cache invalidation requested`, {
      targetUserId: userId,
      requestedBy: req.user.id,
      invalidatedCount
    })
    
    res.json({
      success: true,
      message: `Invalidated ${invalidatedCount} user cache entries`,
      data: {
        userId,
        invalidatedCount
      }
    })
  } catch (error) {
    logger.error('Error invalidating user cache:', error)
    res.status(500).json({
      success: false,
      message: 'Failed to invalidate user cache',
      error: error.message
    })
  }
})

/**
 * Invalidate dashboard cache
 * POST /api/v1/cache/invalidate/dashboard
 */
router.post('/invalidate/dashboard', authenticateToken, (req, res) => {
  try {
    const invalidatedCount = cacheInvalidation.invalidateDashboardCache()
    
    logger.info(`Dashboard cache invalidation requested by user ${req.user.id}`, {
      invalidatedCount,
      userId: req.user.id
    })
    
    res.json({
      success: true,
      message: `Invalidated ${invalidatedCount} dashboard cache entries`,
      data: {
        cacheType: 'dashboard',
        invalidatedCount
      }
    })
  } catch (error) {
    logger.error('Error invalidating dashboard cache:', error)
    res.status(500).json({
      success: false,
      message: 'Failed to invalidate dashboard cache',
      error: error.message
    })
  }
})

/**
 * Invalidate financial cache
 * POST /api/v1/cache/invalidate/financial
 */
router.post('/invalidate/financial', authenticateToken, (req, res) => {
  try {
    const invalidatedCount = cacheInvalidation.invalidateFinancialCache()
    
    logger.info(`Financial cache invalidation requested by user ${req.user.id}`, {
      invalidatedCount,
      userId: req.user.id
    })
    
    res.json({
      success: true,
      message: `Invalidated ${invalidatedCount} financial cache entries`,
      data: {
        cacheType: 'financial',
        invalidatedCount
      }
    })
  } catch (error) {
    logger.error('Error invalidating financial cache:', error)
    res.status(500).json({
      success: false,
      message: 'Failed to invalidate financial cache',
      error: error.message
    })
  }
})

/**
 * Invalidate messaging cache
 * POST /api/v1/cache/invalidate/messaging
 * Body: { conversationId?: string }
 */
router.post('/invalidate/messaging', authenticateToken, (req, res) => {
  try {
    const { conversationId } = req.body
    
    const invalidatedCount = cacheInvalidation.invalidateMessagingCache(conversationId)
    
    logger.info(`Messaging cache invalidation requested by user ${req.user.id}`, {
      conversationId,
      invalidatedCount,
      userId: req.user.id
    })
    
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
    })
  } catch (error) {
    logger.error('Error invalidating messaging cache:', error)
    res.status(500).json({
      success: false,
      message: 'Failed to invalidate messaging cache',
      error: error.message
    })
  }
})

/**
 * Perform cache cleanup
 * POST /api/v1/cache/cleanup
 */
router.post('/cleanup', authenticateToken, (req, res) => {
  try {
    const cleanedCount = cacheCleanup.performCleanup()
    
    logger.info(`Cache cleanup requested by user ${req.user.id}`, {
      cleanedCount,
      userId: req.user.id
    })
    
    res.json({
      success: true,
      message: `Cleaned up ${cleanedCount} expired cache entries`,
      data: {
        cleanedCount
      }
    })
  } catch (error) {
    logger.error('Error performing cache cleanup:', error)
    res.status(500).json({
      success: false,
      message: 'Failed to perform cache cleanup',
      error: error.message
    })
  }
})

/**
 * Reset cache statistics
 * POST /api/v1/cache/reset-stats
 */
router.post('/reset-stats', authenticateToken, (req, res) => {
  try {
    // Only allow admins to reset stats
    if (req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions to reset cache statistics'
      })
    }
    
    cacheCleanup.resetStats()
    
    logger.info(`Cache statistics reset by admin user ${req.user.id}`, {
      userId: req.user.id
    })
    
    res.json({
      success: true,
      message: 'Cache statistics have been reset'
    })
  } catch (error) {
    logger.error('Error resetting cache stats:', error)
    res.status(500).json({
      success: false,
      message: 'Failed to reset cache statistics',
      error: error.message
    })
  }
})

/**
 * Manual cache warming trigger
 * POST /api/v1/cache/warm
 */
router.post('/warm', authenticateToken, async (req, res) => {
  try {
    await triggerCacheWarming()
    
    logger.info(`Manual cache warming triggered by user ${req.user.id}`, {
      userId: req.user.id
    })
    
    res.json({
      success: true,
      message: 'Cache warming initiated successfully'
    })
  } catch (error) {
    logger.error('Failed to trigger cache warming:', error)
    res.status(500).json({
      success: false,
      message: 'Failed to initiate cache warming',
      error: error.message
    })
  }
})

/**
 * Get cache warming statistics
 * GET /api/v1/cache/warming-stats
 */
router.get('/warming-stats', authenticateToken, (req, res) => {
  try {
    const warmingStats = getCacheWarmingStats()
    
    res.json({
      success: true,
      data: warmingStats
    })
  } catch (error) {
    logger.error('Failed to get cache warming stats:', error)
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve cache warming statistics',
      error: error.message
    })
  }
})

/**
 * Get performance metrics for dashboard
 * GET /api/v1/cache/performance-metrics
 */
router.get('/performance-metrics', authenticateToken, (req, res) => {
  try {
    const cacheStats = cacheCleanup.getStats()
    const warmingStats = getCacheWarmingStats()
    
    // Mock compression stats - will be replaced with real Redis compression data
    const compressionStats = {
      totalCompressed: Math.floor(Math.random() * 2000000) + 1000000,
      totalUncompressed: Math.floor(Math.random() * 4000000) + 2000000,
      compressionRatio: 0.45 + Math.random() * 0.3, // 0.45-0.75
      brotliUsage: 0.7 + Math.random() * 0.25, // 70-95%
      gzipUsage: 0.05 + Math.random() * 0.25, // 5-30%
      averageCompressionTime: 8 + Math.random() * 10 // 8-18ms
    }
    
    // Mock real-time metrics - will be replaced with actual system metrics
    const realtimeStats = {
      activeConnections: Math.floor(Math.random() * 100) + 30,
      requestsPerSecond: Math.floor(Math.random() * 80) + 20,
      memoryUsage: 20 + Math.random() * 60, // 20-80%
      cpuUsage: 5 + Math.random() * 40 // 5-45%
    }
    
    // Calculate health status
    const { global } = cacheStats
    const hitRate = global.hitRate
    const errorRate = global.errors / (global.hits + global.misses + global.errors) || 0
    
    let healthStatus = 'healthy'
    const issues = []
    
    if (hitRate < 0.5) {
      healthStatus = 'warning'
      issues.push('Low cache hit rate')
    }
    
    if (errorRate > 0.1) {
      healthStatus = 'critical'
      issues.push('High error rate')
    }
    
    if (realtimeStats.memoryUsage > 80) {
      healthStatus = healthStatus === 'critical' ? 'critical' : 'warning'
      issues.push('High memory usage')
    }
    
    const healthData = {
      status: healthStatus,
      issues,
      uptime: global.uptime
    }
    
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
    })
  } catch (error) {
    logger.error('Error getting performance metrics:', error)
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve performance metrics',
      error: error.message
    })
  }
})

/**
 * Get cache health status
 * GET /api/v1/cache/health
 */
router.get('/health', authenticateToken, (req, res) => {
  try {
    const stats = cacheCleanup.getStats()
    const { global, caches } = stats
    
    // Calculate health metrics
    const hitRate = global.hitRate
    const errorRate = global.errors / (global.hits + global.misses + global.errors) || 0
    const totalEntries = Object.values(caches).reduce((sum, cache) => sum + cache.keys, 0)
    
    // Determine health status
    let status = 'healthy'
    const issues = []
    
    if (hitRate < 0.5) {
      status = 'warning'
      issues.push('Low cache hit rate')
    }
    
    if (errorRate > 0.1) {
      status = 'critical'
      issues.push('High error rate')
    }
    
    if (totalEntries > 10000) {
      status = status === 'critical' ? 'critical' : 'warning'
      issues.push('High cache memory usage')
    }
    
    res.json({
      success: true,
      data: {
        status,
        issues,
        metrics: {
          hitRate: Math.round(hitRate * 100) / 100,
          errorRate: Math.round(errorRate * 100) / 100,
          totalEntries,
          uptime: global.uptime
        },
        timestamp: new Date().toISOString()
      }
    })
  } catch (error) {
    logger.error('Error getting cache health:', error)
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve cache health status',
      error: error.message
    })
  }
})

export default router