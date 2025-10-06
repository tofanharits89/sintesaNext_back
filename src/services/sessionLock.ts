/**
 * Session Lock Service
 *
 * Provides distributed locking mechanism for session operations to prevent
 * race conditions between login and session validation.
 *
 * Uses Redis with SET NX (SET if Not eXists) and TTL for distributed locking.
 */

import { randomUUID } from "crypto";
import logger from "../config/logger.js";
import { sessionCache } from "./redisCache.js";

// Lock configuration
const LOCK_DEFAULT_TTL = 30000; // 30 seconds
const LOCK_RETRY_DELAY = 100; // Initial retry delay in ms
const LOCK_MAX_RETRIES = 10; // Maximum retry attempts
const LOCK_RETRY_BACKOFF_MULTIPLIER = 1.5; // Exponential backoff multiplier

/**
 * Lock information interface
 */
interface LockInfo {
  resourceId: string;
  lockId: string;
  acquiredAt: number;
  ttl: number;
}

/**
 * Session Lock class for distributed session operation locking
 */
export class SessionLock {
  private resourceId: string;
  private lockId: string;
  private acquiredAt: number;
  private ttl: number;
  private isAcquired: boolean = false;

  constructor(resourceId: string, ttl: number = LOCK_DEFAULT_TTL) {
    this.resourceId = resourceId;
    this.lockId = `lock:${randomUUID()}`;
    this.ttl = ttl;
    this.acquiredAt = 0;
  }

  /**
   * Attempt to acquire the lock
   * @param retryCount Current retry attempt number
   * @returns Promise<boolean> True if lock acquired successfully
   */
  private async acquireLock(retryCount: number = 0): Promise<boolean> {
    const lockKey = `session_lock:${this.resourceId}`;
    const now = Date.now();

    try {
      // Use SET with NX and PX options for atomic lock acquisition
      const client = sessionCache.getClient();
      if (!client) {
        logger.warn(`[SessionLock] Redis client not available, allowing operation without lock`, {
          resourceId: this.resourceId,
          lockId: this.lockId,
        });
        // If Redis is not available, allow the operation to proceed
        // This is a graceful degradation - we lose distributed locking but don't block operations
        this.isAcquired = true;
        this.acquiredAt = now;
        return true;
      }

      const result = await client.set(
        lockKey,
        this.lockId,
        "PX", // Set expiration in milliseconds
        this.ttl,
        "NX", // Only set if key doesn't exist
      );

      if (result === "OK") {
        this.isAcquired = true;
        this.acquiredAt = now;

        logger.debug(`[SessionLock] Lock acquired`, {
          resourceId: this.resourceId,
          lockId: this.lockId,
          acquiredAt: this.acquiredAt,
          ttl: this.ttl,
          retryCount,
        });

        return true;
      }

      // Lock not acquired, check if we should retry
      if (retryCount < LOCK_MAX_RETRIES) {
        const delay = LOCK_RETRY_DELAY * Math.pow(LOCK_RETRY_BACKOFF_MULTIPLIER, retryCount);

        logger.debug(`[SessionLock] Lock busy, retrying in ${delay}ms`, {
          resourceId: this.resourceId,
          lockId: this.lockId,
          retryCount: retryCount + 1,
          maxRetries: LOCK_MAX_RETRIES,
        });

        // Wait before retry
        await new Promise((resolve) => setTimeout(resolve, delay));
        return this.acquireLock(retryCount + 1);
      }

      logger.warn(`[SessionLock] Failed to acquire lock after ${LOCK_MAX_RETRIES} attempts`, {
        resourceId: this.resourceId,
        lockId: this.lockId,
      });

      return false;
    } catch (error: any) {
      logger.error(`[SessionLock] Error acquiring lock`, {
        resourceId: this.resourceId,
        lockId: this.lockId,
        error: error.message,
        retryCount,
      });
      throw error;
    }
  }

  /**
   * Attempt to acquire the lock with timeout
   * @param timeoutMs Maximum time to wait for lock acquisition
   * @returns Promise<boolean> True if lock acquired successfully
   */
  async acquire(timeoutMs: number = 10000): Promise<boolean> {
    const startTime = Date.now();

    return new Promise((resolve, reject) => {
      const attemptAcquire = async (retryCount: number = 0) => {
        try {
          const acquired = await this.acquireLock(retryCount);

          if (acquired) {
            resolve(true);
            return;
          }

          // Check timeout
          if (Date.now() - startTime > timeoutMs) {
            logger.warn(`[SessionLock] Lock acquisition timeout`, {
              resourceId: this.resourceId,
              lockId: this.lockId,
              timeoutMs,
              elapsed: Date.now() - startTime,
            });
            resolve(false);
            return;
          }

          // Continue retrying
          const delay = LOCK_RETRY_DELAY * Math.pow(LOCK_RETRY_BACKOFF_MULTIPLIER, retryCount);
          setTimeout(() => attemptAcquire(retryCount + 1), delay);
        } catch (error) {
          reject(error);
        }
      };

      attemptAcquire();
    });
  }

  /**
   * Release the lock
   * @returns Promise<boolean> True if lock released successfully
   */
  async release(): Promise<boolean> {
    if (!this.isAcquired) {
      logger.warn(`[SessionLock] Attempted to release non-acquired lock`, {
        resourceId: this.resourceId,
        lockId: this.lockId,
      });
      return false;
    }

    const lockKey = `session_lock:${this.resourceId}`;
    const heldTime = Date.now() - this.acquiredAt;

    try {
      // Use Lua script to atomically verify lock ownership and release
      const luaScript = `
        if redis.call("GET", KEYS[1]) == ARGV[1] then
          return redis.call("DEL", KEYS[1])
        else
          return 0
        end
      `;

      const client = sessionCache.getClient();
      if (!client) {
        // Redis not available, but we allowed the operation to proceed
        // Just mark as released
        this.isAcquired = false;
        logger.debug(`[SessionLock] Lock released (no Redis)`, {
          resourceId: this.resourceId,
          lockId: this.lockId,
          heldTime,
        });
        return true;
      }

      const result = await client.eval(
        luaScript,
        1, // Number of keys
        lockKey,
        this.lockId,
      );

      const released = result === 1;

      if (released) {
        this.isAcquired = false;
        logger.debug(`[SessionLock] Lock released`, {
          resourceId: this.resourceId,
          lockId: this.lockId,
          heldTime,
          ttl: this.ttl,
        });
      } else {
        logger.warn(`[SessionLock] Lock release failed - not owner`, {
          resourceId: this.resourceId,
          lockId: this.lockId,
          result,
        });
      }

      return released;
    } catch (error: any) {
      logger.error(`[SessionLock] Error releasing lock`, {
        resourceId: this.resourceId,
        lockId: this.lockId,
        error: error.message,
        heldTime,
      });
      throw error;
    }
  }

  /**
   * Check if lock is still valid (not expired)
   * @returns Promise<boolean> True if lock is still valid
   */
  async isValid(): Promise<boolean> {
    if (!this.isAcquired) {
      return false;
    }

    const lockKey = `session_lock:${this.resourceId}`;
    const elapsed = Date.now() - this.acquiredAt;

    // If TTL has passed, lock is invalid
    if (elapsed > this.ttl) {
      this.isAcquired = false;
      return false;
    }

    try {
      const client = sessionCache.getClient();
      if (!client) {
        // Redis not available, assume lock is still valid if not expired
        return elapsed <= this.ttl;
      }

      const lockValue = await client.get(lockKey);
      const isValid = lockValue === this.lockId;

      if (!isValid) {
        this.isAcquired = false;
        logger.warn(`[SessionLock] Lock no longer valid`, {
          resourceId: this.resourceId,
          lockId: this.lockId,
          elapsed,
          ttl: this.ttl,
        });
      }

      return isValid;
    } catch (error: any) {
      logger.error(`[SessionLock] Error checking lock validity`, {
        resourceId: this.resourceId,
        lockId: this.lockId,
        error: error.message,
      });
      return false;
    }
  }

  /**
   * Get lock information
   * @returns LockInfo
   */
  getInfo(): LockInfo {
    return {
      resourceId: this.resourceId,
      lockId: this.lockId,
      acquiredAt: this.acquiredAt,
      ttl: this.ttl,
    };
  }

  /**
   * Extend lock TTL
   * @param additionalTtlMs Additional TTL in milliseconds
   * @returns Promise<boolean> True if lock extended successfully
   */
  async extend(additionalTtlMs: number): Promise<boolean> {
    if (!this.isAcquired) {
      return false;
    }

    const lockKey = `session_lock:${this.resourceId}`;
    const newTtl = this.ttl + additionalTtlMs;

    try {
      // Use Lua script to atomically verify lock ownership and extend TTL
      const luaScript = `
        if redis.call("GET", KEYS[1]) == ARGV[1] then
          return redis.call("PEXPIRE", KEYS[1], ARGV[2])
        else
          return 0
        end
      `;

      const client = sessionCache.getClient();
      if (!client) {
        // Redis not available, just update local TTL
        this.ttl = newTtl;
        logger.debug(`[SessionLock] Lock extended (no Redis)`, {
          resourceId: this.resourceId,
          lockId: this.lockId,
          additionalTtl: additionalTtlMs,
          newTtl: this.ttl,
        });
        return true;
      }

      const result = await client.eval(
        luaScript,
        1, // Number of keys
        lockKey,
        this.lockId,
        newTtl,
      );

      const extended = result === 1;

      if (extended) {
        this.ttl = newTtl;
        logger.debug(`[SessionLock] Lock extended`, {
          resourceId: this.resourceId,
          lockId: this.lockId,
          additionalTtl: additionalTtlMs,
          newTtl: this.ttl,
        });
      }

      return extended;
    } catch (error: any) {
      logger.error(`[SessionLock] Error extending lock`, {
        resourceId: this.resourceId,
        lockId: this.lockId,
        additionalTtl: additionalTtlMs,
        error: error.message,
      });
      return false;
    }
  }
}

/**
 * Session Lock Manager
 * Provides utility functions for session locking
 */
export class SessionLockManager {
  /**
   * Create a new session lock for a user
   * @param userId User ID
   * @param ttl Optional TTL in milliseconds
   * @returns SessionLock instance
   */
  static createUserLock(userId: number | string, ttl?: number): SessionLock {
    return new SessionLock(`user:${userId}`, ttl);
  }

  /**
   * Create a new session lock for a session
   * @param sessionId Session ID
   * @param ttl Optional TTL in milliseconds
   * @returns SessionLock instance
   */
  static createSessionLock(sessionId: string, ttl?: number): SessionLock {
    return new SessionLock(`session:${sessionId}`, ttl);
  }

  /**
   * Create a new session lock for a token
   * @param tokenHash Token hash
   * @param ttl Optional TTL in milliseconds
   * @returns SessionLock instance
   */
  static createTokenLock(tokenHash: string, ttl?: number): SessionLock {
    return new SessionLock(`token:${tokenHash}`, ttl);
  }

  /**
   * Execute a function with a lock (auto-release)
   * @param lock SessionLock instance
   * @param fn Function to execute while holding lock
   * @returns Promise<T> Result of the function
   */
  static async withLock<T>(lock: SessionLock, fn: () => Promise<T>): Promise<T> {
    const acquired = await lock.acquire();

    if (!acquired) {
      throw new Error(`Failed to acquire lock for ${lock.getInfo().resourceId}`);
    }

    try {
      const result = await fn();
      return result;
    } finally {
      // Always try to release the lock
      try {
        await lock.release();
      } catch (error: any) {
        logger.error(`[SessionLockManager] Error releasing lock in finally block`, {
          resourceId: lock.getInfo().resourceId,
          lockId: lock.getInfo().lockId,
          error: error.message,
        });
      }
    }
  }

  /**
   * Execute a function with a lock (auto-release) with timeout
   * @param lock SessionLock instance
   * @param fn Function to execute while holding lock
   * @param timeoutMs Lock acquisition timeout
   * @returns Promise<T> Result of the function
   */
  static async withLockTimeout<T>(
    lock: SessionLock,
    fn: () => Promise<T>,
    timeoutMs: number,
  ): Promise<T> {
    const acquired = await lock.acquire(timeoutMs);

    if (!acquired) {
      throw new Error(
        `Failed to acquire lock for ${lock.getInfo().resourceId} within ${timeoutMs}ms`,
      );
    }

    try {
      const result = await fn();
      return result;
    } finally {
      // Always try to release the lock
      try {
        await lock.release();
      } catch (error: any) {
        logger.error(`[SessionLockManager] Error releasing lock in finally block`, {
          resourceId: lock.getInfo().resourceId,
          lockId: lock.getInfo().lockId,
          error: error.message,
        });
      }
    }
  }

  /**
   * Force clear a lock (emergency use only)
   * @param resourceId Resource ID
   * @returns Promise<boolean> True if lock was cleared
   */
  static async forceClearLock(resourceId: string): Promise<boolean> {
    const lockKey = `session_lock:${resourceId}`;

    try {
      const client = sessionCache.getClient();
      if (!client) {
        logger.warn(`[SessionLockManager] Cannot force clear lock - Redis not available`, {
          resourceId,
        });
        return false;
      }

      const result = await client.del(lockKey);
      const cleared = result > 0;

      if (cleared) {
        logger.warn(`[SessionLockManager] Force cleared lock`, {
          resourceId,
          lockKey,
        });
      }

      return cleared;
    } catch (error: any) {
      logger.error(`[SessionLockManager] Error force clearing lock`, {
        resourceId,
        error: error.message,
      });
      return false;
    }
  }
}

export default SessionLockManager;
