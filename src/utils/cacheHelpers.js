import logger from "../config/logger.js";

/**
 * Generic cache wrapper that maintains existing behavior
 * Handles cache check, data fetching, and cache setting
 */
export const withCache = async (cacheInstance, cacheKey, dataFetcher, ttl = null) => {
  try {
    // Check cache first
    const cached = await cacheInstance.get(cacheKey);
    if (cached) {
      return { data: cached, cached: true };
    }

    // Fetch fresh data
    const freshData = await dataFetcher();

    // Cache the result
    if (ttl !== null) {
      await cacheInstance.set(cacheKey, freshData, ttl);
    } else {
      await cacheInstance.set(cacheKey, freshData);
    }

    return { data: freshData, cached: false };
  } catch (error) {
    logger.error(`Cache operation failed for key ${cacheKey}: ${error.message}`);
    // If cache fails, still try to fetch data
    const freshData = await dataFetcher();
    return { data: freshData, cached: false };
  }
};

/**
 * Cache invalidation helper
 * Maintains existing cache clearing behavior
 */
export const invalidateCache = async (cacheInstance, patterns = []) => {
  try {
    if (patterns.length === 0) {
      return;
    }

    const keys = await cacheInstance.keys();
    
    for (const pattern of patterns) {
      const keysToDelete = keys.filter((key) => {
        if (typeof pattern === "string") {
          return key.startsWith(pattern);
        }
        if (pattern instanceof RegExp) {
          return pattern.test(key);
        }
        return false;
      });

      for (const key of keysToDelete) {
        await cacheInstance.del(key);
      }
    }
  } catch (error) {
    logger.error(`Cache invalidation failed: ${error.message}`);
  }
};

/**
 * Generate cache key helper
 * Maintains existing key generation patterns
 */
export const generateCacheKey = (prefix, params = {}) => {
  const keyParts = [prefix];
  
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      keyParts.push(`${key}_${value}`);
    } else {
      keyParts.push(`${key}_all`);
    }
  });
  
  return keyParts.join("_");
};

/**
 * TTL helper for Jakarta timezone rollover
 * Maintains existing TTL calculation behavior
 */
export const secondsUntilNextJakartaRollover = (bufferMinutes = 5) => {
  const now = new Date();
  const today005Utc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, bufferMinutes, 0, 0),
  );
  const next = now < today005Utc ? today005Utc : new Date(today005Utc.getTime() + 24 * 3600 * 1000);
  return Math.max(60, Math.floor((next.getTime() - now.getTime()) / 1000));
};

/**
 * Cached endpoint wrapper
 * Maintains existing response format behavior
 */
export const cachedEndpoint = (cacheInstance, keyGenerator, dataFetcher, ttlFn = null) => {
  return async (req, res) => {
    try {
      const cacheKey = typeof keyGenerator === "function" ? keyGenerator(req) : keyGenerator;
      const ttl = typeof ttlFn === "function" ? ttlFn() : ttlFn;

      const result = await withCache(cacheInstance, cacheKey, () => dataFetcher(req), ttl);

      return res.json({
        success: true,
        data: result.data,
        ...(result.cached && { cached: true }),
      });
    } catch (error) {
      throw error; // Let the error handler deal with it
    }
  };
};