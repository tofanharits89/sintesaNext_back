// Shared cache utilities
// Re-export simplified cache service

// Re-export new simplified cache
export { cache, getCache, setCache, delCache, hasCache, clearCachePattern } from '../../services/infrastructure/cache/cache.js';

// Re-export cache middleware utilities
export {
  cacheMiddleware,
  apiCache,
  dashboardCache,
  noCache,
  staticCache,
  healthCache,
  cacheInvalidation,
  cacheStats,
  cacheCleanup
} from '../../middleware/cacheMiddleware.js';

