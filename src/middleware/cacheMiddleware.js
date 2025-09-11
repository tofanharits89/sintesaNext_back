/**
 * Enhanced Cache Middleware
 * Provides advanced caching capabilities with Vary headers, active invalidation, and cleanup
 */

import NodeCache from 'node-cache'
import { createHash } from 'crypto'
import { logger } from '../config/logger.js'

// Cache instances for different data types
const caches = {
  dashboard: new NodeCache({ stdTTL: 300, checkperiod: 60 }), // 5 minutes
  financial: new NodeCache({ stdTTL: 180, checkperiod: 30 }), // 3 minutes
  user: new NodeCache({ stdTTL: 600, checkperiod: 120 }), // 10 minutes
  messaging: new NodeCache({ stdTTL: 60, checkperiod: 15 }), // 1 minute
  default: new NodeCache({ stdTTL: 300, checkperiod: 60 }) // 5 minutes default
}

// Cache statistics
const cacheStats = {
  hits: 0,
  misses: 0,
  sets: 0,
  deletes: 0,
  errors: 0,
  lastReset: Date.now()
}

/**
 * Generate cache key based on request
 */
function generateCacheKey(req) {
  const { method, originalUrl, query, headers } = req
  const userId = req.user?.id || 'anonymous'
  
  // Include relevant headers that affect response
  const relevantHeaders = {
    'accept-language': headers['accept-language'],
    'user-agent': headers['user-agent']?.split(' ')[0], // Just browser type
    'accept': headers['accept']
  }
  
  const keyData = {
    method,
    url: originalUrl,
    query,
    userId,
    headers: relevantHeaders
  }
  
  return createHash('md5').update(JSON.stringify(keyData)).digest('hex')
}

/**
 * Determine cache type based on request path
 */
function getCacheType(path) {
  if (path.includes('/dashboard') || path.includes('/stats')) return 'dashboard'
  if (path.includes('/mbg') || path.includes('/financial')) return 'financial'
  if (path.includes('/users') || path.includes('/auth')) return 'user'
  if (path.includes('/messages') || path.includes('/conversations')) return 'messaging'
  return 'default'
}

/**
 * Get appropriate cache instance
 */
function getCache(type) {
  return caches[type] || caches.default
}

/**
 * Enhanced cache middleware with Vary headers and active invalidation
 */
export function enhancedCacheMiddleware(options = {}) {
  const {
    defaultTTL = 300,
    varyHeaders = ['Accept', 'Accept-Language', 'Authorization'],
    skipPaths = ['/auth/login', '/auth/logout', '/auth/refresh'],
    skipMethods = ['POST', 'PUT', 'DELETE', 'PATCH'],
    enableStats = true
  } = options

  return (req, res, next) => {
    const { method, path } = req
    
    // Skip caching for certain paths and methods
    if (skipPaths.some(p => path.includes(p)) || skipMethods.includes(method)) {
      return next()
    }

    // Add Vary headers for better cache control
    res.set('Vary', varyHeaders.join(', '))
    
    const cacheType = getCacheType(path)
    const cache = getCache(cacheType)
    const cacheKey = generateCacheKey(req)
    
    // Try to get from cache
    try {
      const cachedData = cache.get(cacheKey)
      
      if (cachedData) {
        if (enableStats) cacheStats.hits++
        
        logger.debug(`Cache hit for ${method} ${path}`, {
          cacheKey,
          cacheType,
          userId: req.user?.id
        })
        
        // Set cache headers
        res.set({
          'X-Cache': 'HIT',
          'X-Cache-Type': cacheType,
          'X-Cache-Key': cacheKey.substring(0, 8),
          'Cache-Control': `public, max-age=${cache.options.stdTTL}`
        })
        
        return res.json(cachedData)
      }
    } catch (error) {
      if (enableStats) cacheStats.errors++
      logger.error('Cache retrieval error:', error)
    }
    
    // Cache miss - continue to route handler
    if (enableStats) cacheStats.misses++
    
    // Override res.json to cache the response
    const originalJson = res.json
    res.json = function(data) {
      // Only cache successful responses
      if (res.statusCode >= 200 && res.statusCode < 300) {
        try {
          cache.set(cacheKey, data)
          if (enableStats) cacheStats.sets++
          
          logger.debug(`Cached response for ${method} ${path}`, {
            cacheKey,
            cacheType,
            dataSize: JSON.stringify(data).length,
            userId: req.user?.id
          })
          
          // Set cache headers
          res.set({
            'X-Cache': 'MISS',
            'X-Cache-Type': cacheType,
            'X-Cache-Key': cacheKey.substring(0, 8),
            'Cache-Control': `public, max-age=${cache.options.stdTTL}`
          })
        } catch (error) {
          if (enableStats) cacheStats.errors++
          logger.error('Cache storage error:', error)
        }
      }
      
      return originalJson.call(this, data)
    }
    
    next()
  }
}

/**
 * Active cache invalidation functions
 */
export const cacheInvalidation = {
  /**
   * Invalidate cache by pattern
   */
  invalidateByPattern(pattern, cacheType = 'all') {
    const targetCaches = cacheType === 'all' ? Object.values(caches) : [getCache(cacheType)]
    let invalidatedCount = 0
    
    targetCaches.forEach(cache => {
      const keys = cache.keys()
      keys.forEach(key => {
        if (key.includes(pattern)) {
          cache.del(key)
          invalidatedCount++
        }
      })
    })
    
    if (cacheStats) cacheStats.deletes += invalidatedCount
    
    logger.info(`Invalidated ${invalidatedCount} cache entries matching pattern: ${pattern}`, {
      pattern,
      cacheType,
      invalidatedCount
    })
    
    return invalidatedCount
  },
  
  /**
   * Invalidate user-specific cache
   */
  invalidateUserCache(userId) {
    return this.invalidateByPattern(`"userId":"${userId}"`, 'user')
  },
  
  /**
   * Invalidate dashboard cache
   */
  invalidateDashboardCache() {
    const cache = getCache('dashboard')
    const keyCount = cache.keys().length
    cache.flushAll()
    
    if (cacheStats) cacheStats.deletes += keyCount
    
    logger.info(`Invalidated all dashboard cache (${keyCount} entries)`)
    return keyCount
  },
  
  /**
   * Invalidate financial data cache
   */
  invalidateFinancialCache() {
    const cache = getCache('financial')
    const keyCount = cache.keys().length
    cache.flushAll()
    
    if (cacheStats) cacheStats.deletes += keyCount
    
    logger.info(`Invalidated all financial cache (${keyCount} entries)`)
    return keyCount
  },
  
  /**
   * Invalidate messaging cache
   */
  invalidateMessagingCache(conversationId = null) {
    if (conversationId) {
      return this.invalidateByPattern(`"conversationId":"${conversationId}"`, 'messaging')
    } else {
      const cache = getCache('messaging')
      const keyCount = cache.keys().length
      cache.flushAll()
      
      if (cacheStats) cacheStats.deletes += keyCount
      
      logger.info(`Invalidated all messaging cache (${keyCount} entries)`)
      return keyCount
    }
  }
}

/**
 * Cache cleanup and maintenance
 */
export const cacheCleanup = {
  /**
   * Perform cache cleanup
   */
  performCleanup() {
    let totalCleaned = 0
    
    Object.entries(caches).forEach(([type, cache]) => {
      const beforeCount = cache.keys().length
      
      // Force garbage collection
      cache.checkData()
      
      const afterCount = cache.keys().length
      const cleaned = beforeCount - afterCount
      totalCleaned += cleaned
      
      if (cleaned > 0) {
        logger.info(`Cleaned ${cleaned} expired entries from ${type} cache`)
      }
    })
    
    return totalCleaned
  },
  
  /**
   * Get cache statistics
   */
  getStats() {
    const cacheDetails = {}
    
    Object.entries(caches).forEach(([type, cache]) => {
      cacheDetails[type] = {
        keys: cache.keys().length,
        hits: cache.getStats().hits,
        misses: cache.getStats().misses,
        ksize: cache.getStats().ksize,
        vsize: cache.getStats().vsize
      }
    })
    
    return {
      global: {
        ...cacheStats,
        uptime: Date.now() - cacheStats.lastReset,
        hitRate: cacheStats.hits / (cacheStats.hits + cacheStats.misses) || 0
      },
      caches: cacheDetails
    }
  },
  
  /**
   * Reset cache statistics
   */
  resetStats() {
    cacheStats.hits = 0
    cacheStats.misses = 0
    cacheStats.sets = 0
    cacheStats.deletes = 0
    cacheStats.errors = 0
    cacheStats.lastReset = Date.now()
    
    // Reset individual cache stats
    Object.values(caches).forEach(cache => {
      cache.getStats().hits = 0
      cache.getStats().misses = 0
    })
    
    logger.info('Cache statistics reset')
  }
}

/**
 * Schedule periodic cache cleanup
 */
setInterval(() => {
  cacheCleanup.performCleanup()
}, 5 * 60 * 1000) // Every 5 minutes

// Export cache instances for direct access if needed
export { caches, cacheStats }