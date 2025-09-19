import { Request, Response } from 'express';
import logger from '../config/logger.js';

// Type definitions for cache operations
// Interface matching the actual RedisCache implementation
export interface CacheInstance {
  get(key: string): Promise<any>;
  set(key: string, value: any, ttl?: number | null): Promise<boolean>;
  del(key: string): Promise<boolean>;
  keys(): Promise<string[]>;
  has?(key: string): Promise<boolean>;
  flushAll?(): Promise<boolean>;
  getStats?(): Promise<any>;
  close?(): Promise<void>;
}

export interface CacheResult<T = any> {
  data: T;
  cached: boolean;
}

export type DataFetcher<T = any> = () => Promise<T>;
export type KeyGenerator = (req: Request) => string;
export type TTLFunction = () => number;

/**
 * Generic cache wrapper that maintains existing behavior
 * Handles cache check, data fetching, and cache setting
 */
export const withCache = async <T = any>(
  cacheInstance: CacheInstance,
  cacheKey: string,
  dataFetcher: DataFetcher<T>,
  ttl: number | null = null
): Promise<CacheResult<T>> => {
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
  } catch (error: any) {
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
export const invalidateCache = async (
  cacheInstance: CacheInstance,
  patterns: (string | RegExp)[] = []
): Promise<void> => {
  try {
    if (patterns.length === 0) {
      return;
    }

    const keys = await cacheInstance.keys();
    
    for (const pattern of patterns) {
      const keysToDelete = keys.filter((key) => {
        if (typeof pattern === 'string') {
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
  } catch (error: any) {
    logger.error(`Cache invalidation failed: ${error.message}`);
  }
};

/**
 * Generate cache key helper
 * Maintains existing key generation patterns
 */
export const generateCacheKey = (
  prefix: string,
  params: Record<string, any> = {}
): string => {
  const keyParts = [prefix];
  
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      keyParts.push(`${key}_${value}`);
    } else {
      keyParts.push(`${key}_all`);
    }
  });
  
  return keyParts.join('_');
};

/**
 * TTL helper for Jakarta timezone rollover
 * Maintains existing TTL calculation behavior
 */
export const secondsUntilNextJakartaRollover = (bufferMinutes: number = 5): number => {
  const now = new Date();
  const today005Utc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, bufferMinutes, 0, 0)
  );
  const next = now < today005Utc ? today005Utc : new Date(today005Utc.getTime() + 24 * 3600 * 1000);
  return Math.max(60, Math.floor((next.getTime() - now.getTime()) / 1000));
};

/**
 * Cached endpoint wrapper
 * Maintains existing response format behavior
 */
export const cachedEndpoint = (
  cacheInstance: CacheInstance,
  keyGenerator: KeyGenerator | string,
  dataFetcher: (req: Request) => Promise<any>,
  ttlFn: TTLFunction | number | null = null
) => {
  return async (req: Request, res: Response): Promise<Response> => {
    try {
      const cacheKey = typeof keyGenerator === 'function' ? keyGenerator(req) : keyGenerator;
      const ttl = typeof ttlFn === 'function' ? ttlFn() : ttlFn;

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