/**
 * Redis Cache Service
 * Provides caching functionality with Redis backend and NodeCache fallback
 * Maintains compatibility with existing NodeCache API
 */

import Redis from 'ioredis';
import NodeCache from 'node-cache';
import { promisify } from 'util';
import { brotliCompress, brotliDecompress, gzip, gunzip } from 'zlib';
import logger from '../config/logger.js';

// Promisify compression functions
const brotliCompressAsync = promisify(brotliCompress);
const brotliDecompressAsync = promisify(brotliDecompress);
const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

/**
 * Cache options interface
 */
interface CacheOptions {
  stdTTL?: number;
  checkperiod?: number;
  useClones?: boolean;
  deleteOnExpire?: boolean;
  enableLegacyCallbacks?: boolean;
  maxKeys?: number;
  enableCompression?: boolean;
  compressionThreshold?: number;
  preferBrotli?: boolean;
}

/**
 * Compression statistics interface
 */
interface CompressionStats {
  totalCompressions: number;
  totalDecompressions: number;
  brotliCompressions: number;
  gzipCompressions: number;
  compressionErrors: number;
  totalOriginalSize: number;
  totalCompressedSize: number;
}

/**
 * Compression result interface
 */
interface CompressionResult {
  compressed: Buffer;
  method: string;
  ratio: number;
}

/**
 * Cache entry interface
 */
interface CacheEntry {
  data: string;
  compressed: boolean;
  method: string | null;
  timestamp: number;
}

/**
 * Cache statistics interface
 */
interface CacheStats {
  client: string;
  connected: boolean;
  fallbackStats?: any;
  redis?: {
    keyCount: number;
    memoryInfo: any;
  };
  compression: {
    enabled: boolean;
    threshold?: number;
    preferBrotli?: boolean;
    stats: CompressionStats & {
      averageCompressionRatio: string;
      spaceSaved: number;
      spaceSavedPercentage: string;
    };
  };
  error?: string;
}

/**
 * Redis Cache Class
 * Provides caching functionality with Redis backend and NodeCache fallback
 */
class RedisCache {
  private options: Required<CacheOptions>;
  private compressionStats: CompressionStats;
  private redisClient: any | null;
  private fallbackCache: NodeCache | null;
  private isRedisConnected: boolean;
  private connectionAttempts: number;
  private maxConnectionAttempts: number;
  private reconnectDelay: number;

  constructor(options: CacheOptions = {}) {
    this.options = {
      stdTTL: options.stdTTL || 300, // Default 5 minutes
      checkperiod: options.checkperiod || 600,
      useClones: options.useClones !== false,
      deleteOnExpire: options.deleteOnExpire !== false,
      enableLegacyCallbacks: options.enableLegacyCallbacks || false,
      maxKeys: options.maxKeys || -1,
      // Compression options
      enableCompression: options.enableCompression !== false,
      compressionThreshold: options.compressionThreshold || 1024, // 1KB
      preferBrotli: options.preferBrotli !== false,
      ...options
    };

    // Compression statistics
    this.compressionStats = {
      totalCompressions: 0,
      totalDecompressions: 0,
      brotliCompressions: 0,
      gzipCompressions: 0,
      compressionErrors: 0,
      totalOriginalSize: 0,
      totalCompressedSize: 0
    };

    this.redisClient = null;
    this.fallbackCache = null;
    this.isRedisConnected = false;
    this.connectionAttempts = 0;
    this.maxConnectionAttempts = 3;
    this.reconnectDelay = 5000; // 5 seconds

    this.initializeRedis();
    this.initializeFallback();
  }

  /**
   * Initialize Redis connection
   */
  private async initializeRedis(): Promise<void> {
    try {
      this.redisClient = new (Redis as any)(
        process.env.REDIS_URL || 'redis://localhost:6379',
        {
          retryDelayOnFailover: 100,
          enableReadyCheck: true,
          maxRetriesPerRequest: 3,
          lazyConnect: true,
          keepAlive: 30000,
          connectTimeout: 10000,
          commandTimeout: 5000,
        } as any
      );

      // Event handlers
      this.redisClient.on('connect', () => {
        logger.info('[RedisCache] Connected to Redis server');
        this.isRedisConnected = true;
        this.connectionAttempts = 0;
      });

      this.redisClient.on('ready', () => {
        logger.info('[RedisCache] Redis client ready');
        this.isRedisConnected = true;
      });

      this.redisClient.on('error', (error: Error) => {
        logger.error(`[RedisCache] Redis connection error: ${error.message}`, { error: error.stack });
        this.isRedisConnected = false;
      });

      this.redisClient.on('close', () => {
        logger.warn('[RedisCache] Redis connection closed');
        this.isRedisConnected = false;
      });

      this.redisClient.on('reconnecting', () => {
        logger.info('[RedisCache] Reconnecting to Redis...');
      });

      // Attempt initial connection
      await this.redisClient.connect();
      
    } catch (error: any) {
      logger.error(`[RedisCache] Failed to initialize Redis: ${error.message}`, { error: error.stack });
      this.handleConnectionError();
    }
  }

  /**
   * Initialize fallback NodeCache
   */
  private initializeFallback(): void {
    this.fallbackCache = new NodeCache(this.options);
    logger.info('[RedisCache] Fallback NodeCache initialized');
  }

  /**
   * Handle Redis connection errors
   */
  private handleConnectionError(): void {
    this.connectionAttempts++;
    
    if (this.connectionAttempts <= this.maxConnectionAttempts) {
      logger.warn(`[RedisCache] Attempting to reconnect (${this.connectionAttempts}/${this.maxConnectionAttempts})`);
      setTimeout(() => {
        this.initializeRedis();
      }, this.reconnectDelay * this.connectionAttempts);
    } else {
      logger.error('[RedisCache] Max connection attempts reached, using fallback cache only');
    }
  }

  /**
   * Get underlying Redis client instance.
   * Returns the ioredis client if initialized, otherwise null.
   */
  getClient(): any | null {
    return this.redisClient;
  }

  /**
   * Compress data using Brotli (preferred) or gzip fallback - async optimized
   */
  private async compressData(data: string): Promise<CompressionResult> {
    return new Promise((resolve, reject) => {
      setImmediate(async () => {
        try {
          const originalSize = Buffer.byteLength(data, 'utf8');
          let compressed: Buffer;
          let method: string;

          if (this.options.preferBrotli) {
            try {
              compressed = await brotliCompressAsync(Buffer.from(data, 'utf8'));
              method = 'brotli';
              this.compressionStats.brotliCompressions++;
            } catch {
              compressed = await gzipAsync(Buffer.from(data, 'utf8'));
              method = 'gzip';
              this.compressionStats.gzipCompressions++;
            }
          } else {
            compressed = await gzipAsync(Buffer.from(data, 'utf8'));
            method = 'gzip';
            this.compressionStats.gzipCompressions++;
          }

          const compressedSize = compressed.length;
          const ratio = originalSize > 0 ? (compressedSize / originalSize) : 1;

          this.compressionStats.totalCompressions++;
          this.compressionStats.totalOriginalSize += originalSize;
          this.compressionStats.totalCompressedSize += compressedSize;

          resolve({ compressed, method, ratio });
        } catch (error: any) {
          this.compressionStats.compressionErrors++;
          reject(error);
        }
      });
    });
  }

  /**
   * Decompress data based on method
   */
  private async decompressData(compressedData: Buffer, method: string): Promise<string> {
    try {
      let decompressed: Buffer;

      if (method === 'brotli') {
        decompressed = await brotliDecompressAsync(compressedData);
      } else if (method === 'gzip') {
        decompressed = await gunzipAsync(compressedData);
      } else {
        throw new Error(`Unknown compression method: ${method}`);
      }

      this.compressionStats.totalDecompressions++;
      logger.debug(`[RedisCache] Decompressed data using ${method}`);

      return decompressed.toString('utf8');
    } catch (error: any) {
      this.compressionStats.compressionErrors++;
      logger.error(`[RedisCache] Decompression error (${method}):`, error.message);
      throw error;
    }
  }

  /**
   * Check if data should be compressed
   */
  private shouldCompress(data: string): boolean {
    return this.options.enableCompression && 
           Buffer.byteLength(data, 'utf8') >= this.options.compressionThreshold;
  }

  /**
   * Batch set multiple key-value pairs using Redis pipeline
   */
  async setBatch(entries: Array<{key: string, value: any, ttl?: number}>): Promise<number> {
    if (entries.length === 0) return 0;
    
    try {
      if (this.isRedisConnected && this.redisClient) {
        const pipeline = this.redisClient.pipeline();
        
        for (const entry of entries) {
          const serializedValue = JSON.stringify(entry.value);
          const finalTTL = entry.ttl || this.options.stdTTL;
          
          if (finalTTL > 0) {
            pipeline.setex(entry.key, finalTTL, serializedValue);
          } else {
            pipeline.set(entry.key, serializedValue);
          }
        }
        
        const results = await pipeline.exec();
        const successCount = results?.reduce((count: number, [err]: [Error | null, any]) => 
          err ? count : count + 1, 0) || 0;
        logger.debug(`[RedisCache] Batch set ${successCount}/${entries.length} keys in Redis`);
        return successCount;
      } else {
        let successCount = 0;
        entries.forEach(entry => {
          const ttl = entry.ttl || this.options.stdTTL;
          if (this.fallbackCache!.set(entry.key, entry.value, ttl)) {
            successCount++;
          }
        });
        return successCount;
      }
    } catch (error: any) {
      logger.error(`[RedisCache] Error batch setting keys:`, error.message);
      return 0;
    }
  }

  /**
   * Set a key-value pair with optional TTL
   */
  async set(key: string, value: any, ttl: number | null = null): Promise<boolean> {
    try {
      const serializedValue = JSON.stringify(value);
      const finalTTL = ttl || this.options.stdTTL;
      let dataToStore = serializedValue;
      let compressionMethod: string | null = null;

      // Check if compression should be applied
      if (this.shouldCompress(serializedValue)) {
        try {
          const compressionResult = await this.compressData(serializedValue);
          dataToStore = compressionResult.compressed.toString('base64');
          compressionMethod = compressionResult.method;
          logger.debug(`[RedisCache] Compressed data for key '${key}' using ${compressionMethod} (ratio: ${compressionResult.ratio.toFixed(3)})`);
        } catch (compressionError: any) {
          logger.warn(`[RedisCache] Compression failed for key '${key}', storing uncompressed:`, compressionError.message);
          // Continue with uncompressed data
        }
      }

      if (this.isRedisConnected && this.redisClient) {
        // Store compression metadata along with data
        const cacheEntry: CacheEntry = {
          data: dataToStore,
          compressed: compressionMethod !== null,
          method: compressionMethod,
          timestamp: Date.now()
        };
        
        const entryString = JSON.stringify(cacheEntry);
        
        if (finalTTL > 0) {
          await this.redisClient.setex(key, finalTTL, entryString);
        } else {
          await this.redisClient.set(key, entryString);
        }
        logger.debug(`[RedisCache] Set key '${key}' in Redis with TTL: ${finalTTL}s${compressionMethod ? ` (${compressionMethod} compressed)` : ''}`);
        return true;
      } else {
        // For fallback cache, store original value (no compression for in-memory)
        const success = this.fallbackCache!.set(key, value, finalTTL);
        logger.debug(`[RedisCache] Set key '${key}' in fallback cache with TTL: ${finalTTL}s`);
        return success;
      }
    } catch (error: any) {
      logger.error(`[RedisCache] Error setting key '${key}':`, error.message);
      // Try fallback on Redis error
      if (this.fallbackCache) {
        const actualTTL = ttl || this.options.stdTTL;
        return this.fallbackCache.set(key, value, actualTTL);
      }
      return false;
    }
  }

  /**
   * Get a value by key
   */
  async get(key: string): Promise<any> {
    try {
      if (this.isRedisConnected && this.redisClient) {
        const value = await this.redisClient.get(key);
        if (value !== null) {
          try {
            const cacheEntry = JSON.parse(value);
            
            // Handle new format with compression metadata
            if (typeof cacheEntry === 'object' && cacheEntry.hasOwnProperty('data')) {
              let finalData = cacheEntry.data;
              
              // Decompress if needed
              if (cacheEntry.compressed && cacheEntry.method) {
                try {
                  const compressedBuffer = Buffer.from(cacheEntry.data, 'base64');
                  finalData = await this.decompressData(compressedBuffer, cacheEntry.method);
                  logger.debug(`[RedisCache] Decompressed data for key '${key}' using ${cacheEntry.method}`);
                } catch (decompressionError: any) {
                  logger.error(`[RedisCache] Decompression failed for key '${key}':`, decompressionError.message);
                  return null;
                }
              }
              
              const parsed = JSON.parse(finalData);
              logger.debug(`[RedisCache] Retrieved key '${key}' from Redis${cacheEntry.compressed ? ` (${cacheEntry.method} compressed)` : ''}`);
              return parsed;
            } else {
              // Handle legacy format (backward compatibility)
              logger.debug(`[RedisCache] Retrieved key '${key}' from Redis (legacy format)`);
              return cacheEntry;
            }
          } catch (parseError: any) {
            logger.error(`[RedisCache] Error parsing cached data for key '${key}':`, parseError.message);
            return null;
          }
        }
        logger.debug(`[RedisCache] Key '${key}' not found in Redis`);
        return null;
      } else {
        // Fallback to NodeCache
        const value = this.fallbackCache!.get(key);
        if (value !== undefined) {
          logger.debug(`[RedisCache] Retrieved key '${key}' from fallback cache`);
          return value;
        }
        logger.debug(`[RedisCache] Key '${key}' not found in fallback cache`);
        return null;
      }
    } catch (error: any) {
      logger.error(`[RedisCache] Error getting key '${key}':`, error.message);
      return null;
    }
  }

  /**
   * Delete a key
   */
  async del(key: string): Promise<boolean> {
    try {
      if (this.isRedisConnected && this.redisClient) {
        const result = await this.redisClient.del(key);
        logger.debug(`[RedisCache] Deleted key '${key}' from Redis`);
        return result > 0;
      } else {
        const result = this.fallbackCache!.del(key);
        logger.debug(`[RedisCache] Deleted key '${key}' from fallback cache`);
        return result > 0;
      }
    } catch (error: any) {
      logger.error(`[RedisCache] Error deleting key '${key}':`, error.message);
      if (this.fallbackCache) {
        return this.fallbackCache.del(key) > 0;
      }
      return false;
    }
  }

  /**
   * Batch delete multiple keys using Redis pipeline
   */
  async delBatch(keys: string[]): Promise<number> {
    if (keys.length === 0) return 0;
    
    try {
      if (this.isRedisConnected && this.redisClient) {
        const pipeline = this.redisClient.pipeline();
        keys.forEach(key => pipeline.del(key));
        const results = await pipeline.exec();
        const deletedCount = results?.reduce((count: number, [err, result]: [Error | null, any]) => 
          err ? count : count + (result as number), 0) || 0;
        logger.debug(`[RedisCache] Batch deleted ${deletedCount}/${keys.length} keys from Redis`);
        return deletedCount;
      } else {
        let deletedCount = 0;
        keys.forEach(key => {
          if (this.fallbackCache!.del(key) > 0) deletedCount++;
        });
        return deletedCount;
      }
    } catch (error: any) {
      logger.error(`[RedisCache] Error batch deleting keys:`, error.message);
      return 0;
    }
  }

  /**
   * Check if a key exists
   */
  async has(key: string): Promise<boolean> {
    try {
      if (this.isRedisConnected && this.redisClient) {
        const exists = await this.redisClient.exists(key);
        return exists === 1;
      } else {
        // Fallback to NodeCache
        return this.fallbackCache!.has(key);
      }
    } catch (error: any) {
      logger.error(`[RedisCache] Error checking key '${key}':`, error.message);
      // Try fallback on Redis error
      if (this.fallbackCache) {
        return this.fallbackCache.has(key);
      }
      return false;
    }
  }

  /**
   * Get all keys
   */
  async keys(): Promise<string[]> {
    try {
      if (this.isRedisConnected && this.redisClient) {
        return await this.redisClient.keys('*');
      } else {
        // Fallback to NodeCache
        return this.fallbackCache!.keys();
      }
    } catch (error: any) {
      logger.error('[RedisCache] Error getting keys:', error.message);
      // Try fallback on Redis error
      if (this.fallbackCache) {
        return this.fallbackCache.keys();
      }
      return [];
    }
  }

  /**
   * Flush all keys
   */
  async flushAll(): Promise<boolean> {
    try {
      if (this.isRedisConnected && this.redisClient) {
        await this.redisClient.flushall();
        logger.info('[RedisCache] Flushed all keys from Redis');
      }
      
      if (this.fallbackCache) {
        this.fallbackCache.flushAll();
        logger.info('[RedisCache] Flushed all keys from fallback cache');
      }
      
      return true;
    } catch (error: any) {
      logger.error('[RedisCache] Error flushing cache:', error.message);
      return false;
    }
  }

  /**
   * Parse Redis info string
   */
  private parseRedisInfo(info: string): Record<string, any> {
    const result: Record<string, any> = {};
    const lines = info.split('\r\n');
    
    for (const line of lines) {
      if (line && !line.startsWith('#')) {
        const [key, value] = line.split(':');
        if (key && value) {
          result[key] = isNaN(Number(value)) ? value : Number(value);
        }
      }
    }
    
    return result;
  }

  /**
   * Get cache statistics
   */
  async getStats(): Promise<CacheStats> {
    try {
      const stats: CacheStats = {
        client: this.getClient(),
        connected: this.isRedisConnected,
        fallbackStats: this.fallbackCache ? this.fallbackCache.getStats() : null,
        compression: {
          enabled: this.options.enableCompression,
          threshold: this.options.compressionThreshold,
          preferBrotli: this.options.preferBrotli,
          stats: {
            ...this.compressionStats,
            averageCompressionRatio: this.compressionStats.totalOriginalSize > 0 
              ? (this.compressionStats.totalCompressedSize / this.compressionStats.totalOriginalSize).toFixed(3)
              : '0',
            spaceSaved: this.compressionStats.totalOriginalSize - this.compressionStats.totalCompressedSize,
            spaceSavedPercentage: this.compressionStats.totalOriginalSize > 0
              ? (((this.compressionStats.totalOriginalSize - this.compressionStats.totalCompressedSize) / this.compressionStats.totalOriginalSize) * 100).toFixed(2)
              : '0'
          }
        }
      };

      if (this.isRedisConnected && this.redisClient) {
        // Get Redis info
        const info = await this.redisClient.info('memory');
        const keyCount = await this.redisClient.dbsize();
        
        stats.redis = {
          keyCount,
          memoryInfo: this.parseRedisInfo(info)
        };
      }

      return stats;
    } catch (error: any) {
      logger.error('[RedisCache] Error getting stats:', error.message);
      return {
        client: this.getClient(),
        connected: this.isRedisConnected,
        error: error.message,
        compression: {
          enabled: this.options.enableCompression,
          stats: {
            ...this.compressionStats,
            averageCompressionRatio: '0',
            spaceSaved: 0,
            spaceSavedPercentage: '0'
          }
        }
      };
    }
  }

  /**
   * Close connections
   */
  async close(): Promise<void> {
    try {
      if (this.redisClient) {
        await this.redisClient.quit();
        logger.info('[RedisCache] Redis connection closed');
      }
      
      if (this.fallbackCache) {
        this.fallbackCache.close();
        logger.info('[RedisCache] Fallback cache closed');
      }
    } catch (error: any) {
      logger.error('[RedisCache] Error closing cache:', error.message);
    }
  }
}

// Lazy initialization to ensure environment variables are loaded first
let _dashboardCache: RedisCache | null = null;
let _transferCache: RedisCache | null = null;
let _sessionCache: RedisCache | null = null;
let _authCache: RedisCache | null = null;

export const dashboardCache = new Proxy({} as RedisCache, {
  get(target, prop) {
    if (!_dashboardCache) {
      _dashboardCache = new RedisCache({ 
        stdTTL: 300, // 5 minutes
        compressionThreshold: 1024, // 1KB - lower threshold for better performance
        enableCompression: true,
        checkperiod: 60 // Check for expired entries every minute
      });
    }
    return (_dashboardCache as any)[prop];
  }
});

export const transferCache = new Proxy({} as RedisCache, {
  get(target, prop) {
    if (!_transferCache) {
      _transferCache = new RedisCache({ 
        stdTTL: 300, // 5 minutes
        compressionThreshold: 1024, // 1KB - transfer data varies in size
        enableCompression: true
      });
    }
    return (_transferCache as any)[prop];
  }
});

export const sessionCache = new Proxy({} as RedisCache, {
  get(target, prop) {
    if (!_sessionCache) {
      _sessionCache = new RedisCache({ 
        stdTTL: 3600, // 1 hour for better performance
        compressionThreshold: 1024, // 1KB - optimized threshold
        enableCompression: true
      });
    }
    return (_sessionCache as any)[prop];
  }
});

export const authCache = new Proxy({} as RedisCache, {
  get(target, prop) {
    if (!_authCache) {
      _authCache = new RedisCache({ 
        stdTTL: 300, // 5 minutes for stable sessions
        compressionThreshold: 2048, // 2KB - avoid compression overhead for small auth data
        enableCompression: true
      });
    }
    return (_authCache as any)[prop];
  }
});

// Export a Redis instance for services that need direct Redis access
// (e.g., distributed locks, token versioning)
// Use lazy initialization to ensure env vars are loaded
let _redis: any = null;
export const redis = new Proxy({} as any, {
  get(target, prop) {
    if (!_redis) {
      _redis = new (Redis as any)(
        process.env.REDIS_URL || 'redis://localhost:6379',
        {
          retryDelayOnFailover: 100,
          maxRetriesPerRequest: 3,
          enableReadyCheck: true,
          lazyConnect: false,
        }
      );
    }
    return _redis[prop];
  }
});

export default RedisCache;