/**
 * Basic Cache Middleware - Simplified Working Version
 */

import { Request, Response, NextFunction } from 'express';
import { cache } from '../services/infrastructure/cache/cache.js';
import logger from '../config/logger.js';

interface CacheOptions {
  defaultTTL?: number;
  skipPaths?: string[];
  skipMethods?: string[];
}

interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
  };
}

/**
 * Express cache middleware function
 */
export function cacheMiddleware(options: CacheOptions = {}): (req: Request, res: Response, next: NextFunction) => void {
  const { defaultTTL = 300 } = options;

  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req || !res || !next) {
      return;
    }

    const method = req.method;
    const path = req.path;
    const originalUrl = req.originalUrl;

    // Skip caching for certain paths and methods
    const skipPaths = ['/auth/login', '/auth/logout'];
    const skipMethods = ['POST', 'PUT', 'DELETE', 'PATCH'];
    
    if (skipPaths.some(p => path.includes(p)) || skipMethods.includes(method)) {
      return next();
    }

    // Only cache GET requests
    if (method !== 'GET') {
      return next();
    }

    // Generate cache key
    const userId = (req as AuthenticatedRequest).user?.id || 'anonymous';
    const cacheKey = `cache:${method}:${originalUrl}:${userId}`;

    // Try to get from cache
    cache.get(cacheKey)
      .then((cachedResponse) => {
        if (cachedResponse) {
          // Set cache headers
          res.set('X-Cache', 'HIT');
          res.set('X-Cache-Key', cacheKey.substring(0, 8));

          // Restore cached response
          if (cachedResponse.headers) {
            res.set(cachedResponse.headers);
          }

          return res.status(cachedResponse.statusCode || 200).json(cachedResponse.body);
        }

        // Cache miss - continue to route handler
        logger.debug(`Cache miss for ${method} ${path}`);

        // Override res.json to cache the response
        const originalJson = res.json;
        res.json = function(data: any) {
          // Only cache successful responses
          if (res.statusCode >= 200 && res.statusCode < 300) {
            const responseToCache = {
              statusCode: res.statusCode,
              headers: {
                'content-type': res.get('content-type') || 'application/json'
              },
              body: data
            };

            cache.set(cacheKey, responseToCache, { ttl: defaultTTL })
              .then(() => {
                logger.debug(`Cached response for ${method} ${path}`);
              })
              .catch((error) => {
                logger.error(`Failed to cache response for ${method} ${path}: ${error.message}`);
              });
          }

          // Call the original json method
          return originalJson.call(this, data);
        };

        // Set cache headers for miss
        res.set('X-Cache', 'MISS');
        res.set('X-Cache-Key', cacheKey.substring(0, 8));

        next();
      })
      .catch((error: Error) => {
        logger.error(`Cache middleware error for ${req?.method || 'UNKNOWN'} ${req?.path || 'UNKNOWN'}:`, error.message);
        next(); // Continue without caching on error
      });
  };
}

/**
 * No cache middleware function
 */
export const noCache = (req: Request, res: Response, next: NextFunction): void => {
  next();
};

/**
 * Cache middleware factory functions
 */
export const healthCache = () => cacheMiddleware({ defaultTTL: 60 });
export const staticCache = () => cacheMiddleware({ defaultTTL: 3600 });
export const apiCache = () => cacheMiddleware({ defaultTTL: 300 });
export const dashboardCache = () => cacheMiddleware({ defaultTTL: 600 });
export const twelveHourCache = () => cacheMiddleware({ defaultTTL: 43200 });
export const dailyPrivateAlignedCache = () => cacheMiddleware({ defaultTTL: 86400 });

/**
 * Global cache functions for compatibility
 */
export const cacheCleanup = {
  getStats: () => cache.getStats(),
  resetStats: () => cache.resetStats(),
  performCleanup: async () => await cache.clearPattern("*"),

  getHitRate: async () => 0,
  getMemoryUsage: async () => ({ used: 0, available: 0 }),
  getCacheSize: async () => ({ keys: 0, size: 0 }),
};

export const cacheInvalidation = {
  invalidateByPattern: async (pattern: string, type?: string) => await cache.clearPattern(pattern),
  // IMPORTANT: scope user invalidation to response cache only to avoid nuking sessions
  // Cached response keys are formatted as: cache:METHOD:originalUrl:userId
  invalidateUserCache: async (userId: string) => await cache.clearPattern(`cache:*:*:${userId}`),
  invalidateDashboardCache: async () => {
    const patterns = [
      "*dashboard*",
      "quickStats*",
      "realisasiPerJenisBelanja*",
      "realisasiKLPaguProgramTerbesar*",
      "trenRealisasiBulananPerJenisBelanja*",
      "realisasiKLPaguTerbesar*",
      "persentaseRealisasiKL*",
      "realisasiKLPerFungsi*",
      "programData*",
      "efisiensi*",
      "*kkp*",
      "*monev-kkp*",
      "*mbg*",
      "*financial*",
    ];
    const results = await Promise.all(patterns.map((p) => cache.clearPattern(p)));
    return results.reduce((sum, count) => sum + count, 0);
  },
  invalidateMonevKkpCache: async () => {
    const patterns = ["*kkp*", "*monev-kkp*"];
    const results = await Promise.all(patterns.map((p) => cache.clearPattern(p)));
    return results.reduce((sum, count) => sum + count, 0);
  },
  invalidateFinancialCache: async () => await cache.clearPattern("*financial*"),
  invalidateMessagingCache: async (conversationId?: string) => {
    return await cache.clearPattern(
      conversationId ? `*conversation*${conversationId}*` : "*conversation*",
    );
  },
};

// Additional exports for compatibility
export const cacheStats = cacheCleanup.getStats;
export const invalidateCache = async (pattern: string) => cacheInvalidation.invalidateByPattern(pattern);

export default {
  cacheMiddleware,
  healthCache,
  staticCache,
  apiCache,
  dashboardCache,
  dailyPrivateAlignedCache,
  noCache,
  cacheCleanup,
  cacheInvalidation,
  cacheStats
};
