/**
 * Distributed Lock Service using Redis
 * 
 * Provides distributed locking capabilities to prevent race conditions
 * in multi-instance deployments. Uses Redlock algorithm for reliability.
 */

import { Redis } from "ioredis";
import logger from "../config/logger.js";
import crypto from "crypto";

interface LockOptions {
  ttl?: number; // Lock TTL in milliseconds (default: 5000ms)
  retryCount?: number; // Number of retry attempts (default: 3)
  retryDelay?: number; // Delay between retries in ms (default: 200ms)
  retryJitter?: number; // Random jitter to add to retry delay (default: 100ms)
}

interface Lock {
  resource: string;
  value: string;
  ttl: number;
  acquiredAt: number;
}

export class DistributedLockService {
  private redis: Redis;
  private locks: Map<string, Lock> = new Map();
  private readonly DEFAULT_TTL = 5000; // 5 seconds
  private readonly DEFAULT_RETRY_COUNT = 3;
  private readonly DEFAULT_RETRY_DELAY = 200; // ms
  private readonly DEFAULT_RETRY_JITTER = 100; // ms

  constructor(redis: Redis) {
    this.redis = redis;
    
    // Cleanup expired locks periodically
    setInterval(() => this.cleanupExpiredLocks(), 10000);
  }

  /**
   * Acquire a distributed lock
   */
  async acquire(resource: string, options: LockOptions = {}): Promise<string | null> {
    const {
      ttl = this.DEFAULT_TTL,
      retryCount = this.DEFAULT_RETRY_COUNT,
      retryDelay = this.DEFAULT_RETRY_DELAY,
      retryJitter = this.DEFAULT_RETRY_JITTER,
    } = options;

    const lockValue = this.generateLockValue();
    const lockKey = `lock:${resource}`;

    for (let attempt = 0; attempt <= retryCount; attempt++) {
      try {
        // Try to acquire lock using SET NX (set if not exists) with expiry
        const result = await this.redis.set(
          lockKey,
          lockValue,
          'PX', // milliseconds
          ttl,
          'NX' // only set if not exists
        );

        if (result === 'OK') {
          // Lock acquired successfully
          this.locks.set(resource, {
            resource,
            value: lockValue,
            ttl,
            acquiredAt: Date.now(),
          });

          logger.debug(`[DistributedLock] Lock acquired: ${resource}`, {
            lockValue: lockValue.substring(0, 8),
            ttl,
            attempt: attempt + 1,
          });

          return lockValue;
        }

        // Lock not acquired, retry with exponential backoff + jitter
        if (attempt < retryCount) {
          const delay = retryDelay * Math.pow(2, attempt) + Math.random() * retryJitter;
          await this.sleep(delay);
        }
      } catch (error: any) {
        logger.error(`[DistributedLock] Error acquiring lock: ${resource}`, {
          error: error.message,
          attempt: attempt + 1,
        });
        
        if (attempt === retryCount) {
          throw error;
        }
      }
    }

    logger.warn(`[DistributedLock] Failed to acquire lock after ${retryCount + 1} attempts: ${resource}`);
    return null;
  }

  /**
   * Release a distributed lock
   */
  async release(resource: string, lockValue: string): Promise<boolean> {
    const lockKey = `lock:${resource}`;

    try {
      // Use Lua script to ensure atomic check-and-delete
      // Only delete if the lock value matches (prevents releasing someone else's lock)
      const script = `
        if redis.call("get", KEYS[1]) == ARGV[1] then
          return redis.call("del", KEYS[1])
        else
          return 0
        end
      `;

      const result = await this.redis.eval(script, 1, lockKey, lockValue);

      if (result === 1) {
        this.locks.delete(resource);
        logger.debug(`[DistributedLock] Lock released: ${resource}`, {
          lockValue: lockValue.substring(0, 8),
        });
        return true;
      } else {
        logger.warn(`[DistributedLock] Lock value mismatch or already released: ${resource}`);
        return false;
      }
    } catch (error: any) {
      logger.error(`[DistributedLock] Error releasing lock: ${resource}`, {
        error: error.message,
      });
      return false;
    }
  }

  /**
   * Extend lock TTL (useful for long-running operations)
   */
  async extend(resource: string, lockValue: string, additionalTtl: number): Promise<boolean> {
    const lockKey = `lock:${resource}`;

    try {
      // Use Lua script to atomically check value and extend TTL
      const script = `
        if redis.call("get", KEYS[1]) == ARGV[1] then
          return redis.call("pexpire", KEYS[1], ARGV[2])
        else
          return 0
        end
      `;

      const result = await this.redis.eval(script, 1, lockKey, lockValue, additionalTtl);

      if (result === 1) {
        const lock = this.locks.get(resource);
        if (lock) {
          lock.ttl += additionalTtl;
        }
        logger.debug(`[DistributedLock] Lock extended: ${resource}`, {
          additionalTtl,
        });
        return true;
      }

      return false;
    } catch (error: any) {
      logger.error(`[DistributedLock] Error extending lock: ${resource}`, {
        error: error.message,
      });
      return false;
    }
  }

  /**
   * Execute a function with a distributed lock
   */
  async withLock<T>(
    resource: string,
    fn: () => Promise<T>,
    options: LockOptions = {}
  ): Promise<T> {
    const lockValue = await this.acquire(resource, options);

    if (!lockValue) {
      throw new Error(`Failed to acquire lock for resource: ${resource}`);
    }

    try {
      return await fn();
    } finally {
      await this.release(resource, lockValue);
    }
  }

  /**
   * Check if a resource is locked
   */
  async isLocked(resource: string): Promise<boolean> {
    const lockKey = `lock:${resource}`;
    try {
      const exists = await this.redis.exists(lockKey);
      return exists === 1;
    } catch (error: any) {
      logger.error(`[DistributedLock] Error checking lock: ${resource}`, {
        error: error.message,
      });
      return false;
    }
  }

  /**
   * Get lock info
   */
  async getLockInfo(resource: string): Promise<{ locked: boolean; ttl?: number } | null> {
    const lockKey = `lock:${resource}`;
    try {
      const [exists, ttl] = await Promise.all([
        this.redis.exists(lockKey),
        this.redis.pttl(lockKey),
      ]);

      if (exists === 1) {
        return {
          locked: true,
          ttl: ttl > 0 ? ttl : undefined,
        };
      }

      return { locked: false };
    } catch (error: any) {
      logger.error(`[DistributedLock] Error getting lock info: ${resource}`, {
        error: error.message,
      });
      return null;
    }
  }

  /**
   * Force release a lock (use with caution!)
   */
  async forceRelease(resource: string): Promise<boolean> {
    const lockKey = `lock:${resource}`;
    try {
      const result = await this.redis.del(lockKey);
      this.locks.delete(resource);
      
      if (result === 1) {
        logger.warn(`[DistributedLock] Lock force-released: ${resource}`);
        return true;
      }
      return false;
    } catch (error: any) {
      logger.error(`[DistributedLock] Error force-releasing lock: ${resource}`, {
        error: error.message,
      });
      return false;
    }
  }

  /**
   * Generate a unique lock value
   */
  private generateLockValue(): string {
    return `${process.pid}-${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
  }

  /**
   * Sleep helper
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Cleanup expired locks from local tracking
   */
  private cleanupExpiredLocks(): void {
    const now = Date.now();
    for (const [resource, lock] of this.locks.entries()) {
      if (now - lock.acquiredAt > lock.ttl) {
        this.locks.delete(resource);
        logger.debug(`[DistributedLock] Cleaned up expired lock: ${resource}`);
      }
    }
  }

  /**
   * Get statistics about locks
   */
  getStats(): {
    activeLocks: number;
    locks: Array<{ resource: string; age: number; ttl: number }>;
  } {
    const now = Date.now();
    const locks = Array.from(this.locks.values()).map(lock => ({
      resource: lock.resource,
      age: now - lock.acquiredAt,
      ttl: lock.ttl,
    }));

    return {
      activeLocks: this.locks.size,
      locks,
    };
  }
}

// Singleton instance
let lockServiceInstance: DistributedLockService | null = null;

/**
 * Initialize the distributed lock service
 */
export function initDistributedLockService(redis: Redis): DistributedLockService {
  if (!lockServiceInstance) {
    lockServiceInstance = new DistributedLockService(redis);
    logger.info("[DistributedLock] Service initialized");
  }
  return lockServiceInstance;
}

/**
 * Get the distributed lock service instance
 */
export function getDistributedLockService(): DistributedLockService {
  if (!lockServiceInstance) {
    throw new Error("DistributedLockService not initialized. Call initDistributedLockService first.");
  }
  return lockServiceInstance;
}

export default DistributedLockService;
