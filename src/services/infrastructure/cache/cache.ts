/**
 * Real Redis Cache Implementation
 */

// Load environment variables first (centralized)
import { loadEnv } from "../../../config/env.js";
loadEnv();

import type { Redis as RedisType } from "ioredis";
import logger from "../../../config/logger.js";

export interface CacheOptions {
  ttl?: number;
  nx?: boolean; // SET if Not eXists (for locking)
}

export interface CachedResponse {
  statusCode?: number;
  headers?: Record<string, string>;
  body?: any;
}

export interface CacheStats {
  hits: number;
  misses: number;
  errors: number;
  hitRate: number;
  uptime: number;
  keyCount: number;
}

export interface SimpleMetrics {
  totalOperations: number;
  averageResponseTime: number;
  errorRate: number;
  lastResetTime: string;
  connected: boolean;
}

/**
 * Redis Cache Wrapper
 */
class RedisCache {
  private redis: any;
  private isConnected: boolean = false;
  private static instance: RedisCache | null = null;
  private connectionAttempts = 0;
  private maxConnectionAttempts = 5;

  private stats: CacheStats = {
    hits: 0,
    misses: 0,
    errors: 0,
    hitRate: 0,
    uptime: Date.now(),
    keyCount: 0,
  };

  private metrics: SimpleMetrics = {
    totalOperations: 0,
    averageResponseTime: 0,
    errorRate: 0,
    lastResetTime: new Date().toISOString(),
    connected: false,
  };

  private startTime: number = Date.now();
  private responseTimes: number[] = [];

  private async initializeRedis(redisConfig: any): Promise<void> {
    try {
      // Use Function constructor to bypass ES module import issues
      const RedisConstructor = (await import("ioredis")).default;
      this.redis = new (RedisConstructor as any)(redisConfig);

      // Set up event handlers after Redis is initialized
      this.redis.on("connect", () => {
        logger.info("Redis connected successfully");
        this.isConnected = true;
        this.metrics.connected = true;
        this.connectionAttempts = 0;
      });

      this.redis.on("error", (error: Error) => {
        this.stats.errors++;
        this.isConnected = false;
        this.metrics.connected = false;
        logger.error("Redis connection error:", error);
      });

      this.redis.on("close", () => {
        logger.warn("Redis connection closed");
        this.isConnected = false;
        this.metrics.connected = false;
      });

      // Try to connect
      await this.redis.connect().catch((err: Error) => {
        logger.error("Redis initial connection failed:", err);
        this.isConnected = false;
        this.metrics.connected = false;
      });

      // Check connection status
      setTimeout(async () => {
        if (!this.isConnected) {
          logger.warn(`Redis connection attempt ${this.connectionAttempts} failed, retrying...`);

          const delay = Math.min(1000 * Math.pow(2, this.connectionAttempts), 30000);

          setTimeout(() => {
            if (!this.isConnected) {
              this.redis.connect().catch((err: Error) => {
                logger.error("Redis reconnection failed:", err);
              });
            }
          }, delay);
        }
      }, 1000);
    } catch (error) {
      logger.error("Failed to initialize Redis:", error);
      throw error;
    }
  }

  private constructor() {
    const redisPassword = process.env.REDIS_PASSWORD;

    logger.debug(`Environment REDIS_HOST: "${process.env.REDIS_HOST}"`);
    logger.debug(`Environment REDIS_PORT: "${process.env.REDIS_PORT}"`);

    const usePassword = redisPassword && redisPassword !== "";

    const redisConfig: any = {
      host: process.env.REDIS_HOST || "localhost",
      port: parseInt(process.env.REDIS_PORT || "6379"),
      retryDelayOnFailover: 100,
      maxRetriesPerRequest: 3,
      lazyConnect: true, // Don't connect immediately
      connectTimeout: 10000,
      commandTimeout: 5000,
      enableOfflineQueue: false,
      max: 10,
      min: 1,
    };

    // Only add password if it's configured
    if (usePassword) {
      redisConfig.password = redisPassword;
      logger.info("Redis configured with password authentication (password masked)");
    } else {
      logger.info("Redis configured without password (development mode)");
    }

    // Initialize Redis with dynamic import (async, but we can't await in constructor)
    this.initializeRedis(redisConfig).catch((error) => {
      logger.error("Failed to initialize Redis in constructor:", error);
    });
  }

  static getInstance(): RedisCache {
    if (!RedisCache.instance) {
      RedisCache.instance = new RedisCache();
    }
    return RedisCache.instance;
  }

  private updateResponseTime(startTime: number): void {
    const duration = Date.now() - startTime;
    this.responseTimes.push(duration);
    if (this.responseTimes.length > 100) {
      this.responseTimes = this.responseTimes.slice(-100);
    }
    this.metrics.averageResponseTime =
      this.responseTimes.reduce((a, b) => a + b, 0) / this.responseTimes.length;
  }

  async get(key: string): Promise<any> {
    const startTime = Date.now();

    try {
      this.metrics.totalOperations++;

      if (!this.redis || !this.isConnected) {
        logger.debug(
          `Cache GET skipped (Redis ${!this.redis ? "not initialized" : "disconnected"}) for key: ${key}`,
        );
        this.stats.misses++;
        this.updateResponseTime(startTime);
        return null;
      }

      const value = await this.redis.get(key);
      if (value !== null) {
        this.stats.hits++;
        this.updateResponseTime(startTime);
        return JSON.parse(value);
      } else {
        this.stats.misses++;
        this.updateResponseTime(startTime);
        return null;
      }
    } catch (error) {
      this.stats.errors++;
      this.metrics.errorRate = this.stats.errors / this.metrics.totalOperations;
      this.updateResponseTime(startTime);
      logger.error(`Cache GET error for key ${key}:`, (error as Error).message);
      return null;
    }
  }

  async ttlSeconds(key: string): Promise<number | null> {
    const startTime = Date.now();
    try {
      this.metrics.totalOperations++;
      if (!this.redis || !this.isConnected) {
        logger.debug(
          `Cache TTL skipped (Redis ${!this.redis ? "not initialized" : "disconnected"}) for key: ${key}`,
        );
        this.updateResponseTime(startTime);
        return null;
      }
      const ttl = await (this.redis as any).ttl(key);
      this.updateResponseTime(startTime);
      // -2: key does not exist, -1: no expire
      if (ttl === -2) return null;
      if (ttl === -1) return null;
      return typeof ttl === "number" ? ttl : null;
    } catch (error) {
      this.stats.errors++;
      this.metrics.errorRate = this.stats.errors / this.metrics.totalOperations;
      this.updateResponseTime(startTime);
      logger.error(`Cache TTL error for key ${key}:`, (error as Error).message);
      return null;
    }
  }

  async set(key: string, value: any, options: CacheOptions = {}): Promise<boolean> {
    const startTime = Date.now();

    try {
      this.metrics.totalOperations++;
      const ttl = options.ttl || 300; // Default 5 minutes
      const stringValue = JSON.stringify(value);

      if (!this.redis || !this.isConnected) {
        logger.debug(
          `Cache SET skipped (Redis ${!this.redis ? "not initialized" : "disconnected"}) for key: ${key}`,
        );
        this.updateResponseTime(startTime);
        return false;
      }

      // Support NX option for locking
      if (options.nx) {
        const result = await this.redis.set(key, stringValue, "EX", ttl, "NX");
        this.updateResponseTime(startTime);
        await this.updateKeyCount();
        return result === "OK";
      }

      await this.redis.setex(key, ttl, stringValue);
      this.updateResponseTime(startTime);

      // Update key count
      await this.updateKeyCount();
      return true;
    } catch (error) {
      this.stats.errors++;
      this.metrics.errorRate = this.stats.errors / this.metrics.totalOperations;
      this.updateResponseTime(startTime);
      logger.error(`Cache SET error for key ${key}:`, (error as Error).message);
      return false;
    }
  }

  async del(key: string): Promise<boolean> {
    const startTime = Date.now();

    try {
      this.metrics.totalOperations++;

      if (!this.redis || !this.isConnected) {
        logger.debug(
          `Cache DEL skipped (Redis ${!this.redis ? "not initialized" : "disconnected"}) for key: ${key}`,
        );
        this.updateResponseTime(startTime);
        return false;
      }

      const result = await this.redis.del(key);
      this.updateResponseTime(startTime);
      await this.updateKeyCount();
      return result > 0;
    } catch (error) {
      this.stats.errors++;
      this.metrics.errorRate = this.stats.errors / this.metrics.totalOperations;
      this.updateResponseTime(startTime);
      logger.error(`Cache DEL error for key ${key}:`, (error as Error).message);
      return false;
    }
  }

  async exists(key: string): Promise<boolean> {
    const startTime = Date.now();

    try {
      this.metrics.totalOperations++;

      if (!this.redis || !this.isConnected) {
        logger.debug(
          `Cache EXISTS skipped (Redis ${!this.redis ? "not initialized" : "disconnected"}) for key: ${key}`,
        );
        this.updateResponseTime(startTime);
        return false;
      }

      const result = await this.redis.exists(key);
      this.updateResponseTime(startTime);
      return result > 0;
    } catch (error) {
      this.stats.errors++;
      this.metrics.errorRate = this.stats.errors / this.metrics.totalOperations;
      this.updateResponseTime(startTime);
      logger.error(`Cache EXISTS error for key ${key}:`, (error as Error).message);
      return false;
    }
  }

  async keys(pattern: string): Promise<string[]> {
    const startTime = Date.now();

    try {
      this.metrics.totalOperations++;

      if (!this.redis || !this.isConnected) {
        logger.debug(
          `Cache KEYS skipped (Redis ${!this.redis ? "not initialized" : "disconnected"}) for pattern: ${pattern}`,
        );
        this.updateResponseTime(startTime);
        return [];
      }

      const result = await this.redis.keys(pattern);
      this.updateResponseTime(startTime);
      return result;
    } catch (error) {
      this.stats.errors++;
      this.metrics.errorRate = this.stats.errors / this.metrics.totalOperations;
      this.updateResponseTime(startTime);
      logger.error(`Cache KEYS error for pattern ${pattern}:`, (error as Error).message);
      return [];
    }
  }

  async clearPattern(pattern: string): Promise<number> {
    const startTime = Date.now();

    try {
      this.metrics.totalOperations++;

      if (!this.redis || !this.isConnected) {
        logger.debug(
          `Cache CLEAR_PATTERN skipped (Redis ${!this.redis ? "not initialized" : "disconnected"}) for pattern: ${pattern}`,
        );
        this.updateResponseTime(startTime);
        return 0;
      }

      const keys = await this.redis.keys(pattern);
      if (keys.length === 0) {
        this.updateResponseTime(startTime);
        return 0;
      }

      // Use pipeline for better performance with multiple keys
      const pipeline = this.redis.pipeline();
      keys.forEach((key: string) => pipeline.del(key));
      const results = await pipeline.exec();

      const deletedCount =
        results?.reduce((sum: number, result: any) => sum + (result[1] as number), 0) || 0;
      this.updateResponseTime(startTime);
      await this.updateKeyCount();

      logger.info(`Cleared ${deletedCount} keys matching pattern: ${pattern}`);
      return deletedCount;
    } catch (error) {
      this.stats.errors++;
      this.metrics.errorRate = this.stats.errors / this.metrics.totalOperations;
      this.updateResponseTime(startTime);
      logger.error(`Cache CLEAR_PATTERN error for pattern ${pattern}:`, (error as Error).message);
      return 0;
    }
  }

  private async updateKeyCount(): Promise<void> {
    try {
      if (this.redis && this.isConnected) {
        this.stats.keyCount = await this.redis.dbsize();
      }
    } catch (error) {
      // Don't log for this non-critical operation
    }
  }

  getStats(): CacheStats {
    const totalRequests = this.stats.hits + this.stats.misses;
    this.stats.hitRate = totalRequests > 0 ? (this.stats.hits / totalRequests) * 100 : 0;
    this.stats.uptime = Date.now() - this.startTime;

    return { ...this.stats };
  }

  getMetrics(): SimpleMetrics {
    return { ...this.metrics };
  }

  getPerformanceMetrics(): SimpleMetrics {
    return { ...this.metrics };
  }

  resetStats(): void {
    this.stats = {
      hits: 0,
      misses: 0,
      errors: 0,
      hitRate: 0,
      uptime: Date.now() - this.startTime,
      keyCount: this.stats.keyCount,
    };

    this.metrics = {
      totalOperations: 0,
      averageResponseTime: 0,
      errorRate: 0,
      lastResetTime: new Date().toISOString(),
      connected: this.isConnected,
    };

    this.responseTimes = [];

    // Update key count after reset
    this.updateKeyCount();

    logger.info("Cache statistics reset");
  }

  getClient(): any {
    return this.redis;
  }

  async disconnect(): Promise<void> {
    try {
      if (this.isConnected) {
        await this.redis.quit();
        this.isConnected = false;
        this.metrics.connected = false;
        logger.info("Cache disconnected");
      }
    } catch (error) {
      logger.error("Cache disconnect error:", (error as Error).message);
    }
  }

  // Health check method
  async healthCheck(): Promise<{ connected: boolean; redisInfo?: any }> {
    try {
      if (!this.isConnected) {
        return { connected: false };
      }

      const info = await this.redis.info();
      return { connected: true, redisInfo: info };
    } catch (error) {
      return { connected: false };
    }
  }
}

// Export singleton instance
export const cache = RedisCache.getInstance();

// Export convenience functions for shared cache usage
export const getCache = (key: string) => cache.get(key);
export const setCache = (key: string, value: any, options?: CacheOptions) =>
  cache.set(key, value, options);
export const delCache = (key: string) => cache.del(key);
export const hasCache = (key: string) => cache.exists(key);
export const getCacheKeys = (pattern: string) => cache.keys(pattern);
export const clearCachePattern = (pattern: string) => cache.clearPattern(pattern);
export const getTTLSeconds = (key: string) => cache.ttlSeconds(key);
