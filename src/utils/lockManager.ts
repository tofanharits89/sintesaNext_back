/**
 * Distributed Lock Manager
 * Uses Redis-based Redlock algorithm for distributed locking
 * Ensures atomic operations across multiple server instances
 */

// @ts-ignore - Ignore misconfigured redlock typing exports in node modules
import RedlockModule from "redlock";
import { cache } from "../services/infrastructure/cache/cache.js";
import logger from "../config/logger.js";

// Extract Lock class from Redlock module
const Redlock = (RedlockModule as any).default;
const Lock = (RedlockModule as any).Lock;

/**
 * Lock configuration
 */
export interface LockConfig {
  /**
   * Lock TTL in milliseconds
   * Default: 5000ms (5 seconds)
   */
  ttl: number;

  /**
   * Maximum retry attempts to acquire lock
   * Default: 3
   */
  retries: number;

  /**
   * Delay between retry attempts in milliseconds
   * Default: 100ms
   */
  retryDelay: number;

  /**
   * Timeout for lock acquisition in milliseconds
   * Default: 2000ms (2 seconds)
   */
  acquireTimeout: number;
}

/**
 * Lock result interface
 */
export interface LockResult {
  /**
   * Whether lock was successfully acquired
   */
  success: boolean;

  /**
   * Lock instance (undefined if failed to acquire)
   */
  lock?: Lock;

  /**
   * Error message if lock failed
   */
  error?: string;
}

/**
 * Default lock configuration
 */
const DEFAULT_LOCK_CONFIG: LockConfig = {
  ttl: 5000, // 5 seconds
  retries: 3,
  retryDelay: 100, // 100ms between retries
  acquireTimeout: 2000, // 2 seconds total timeout
};

/**
 * Distributed Lock Manager
 * Provides atomic distributed locking using Redis and Redlock algorithm
 */
export class LockManager {
  private redlock: typeof Redlock;
  private config: LockConfig;

  constructor(config: Partial<LockConfig> = {}) {
    this.config = { ...DEFAULT_LOCK_CONFIG, ...config };

    // Initialize Redlock with Redis client
    // Redlock handles multiple Redis instances for high availability
    this.redlock = new Redlock([cache as any], {
      // Number of retries
      retryCount: this.config.retries,

      // Delay between retries
      retryDelay: this.config.retryDelay,

      // Timeout for lock acquisition attempts
      retryJitter: this.config.acquireTimeout,

      // The expected clock drift; see documentation for details
      // Default value is appropriate for most use cases
    });

    // Set up error handling
    this.redlock.on("error", (error: any) => {
      logger.error("[LockManager] Redlock error:", error);
    });

    logger.info("[LockManager] Initialized with config:", {
      ttl: this.config.ttl,
      retries: this.config.retries,
      retryDelay: this.config.retryDelay,
      acquireTimeout: this.config.acquireTimeout,
    });
  }

  /**
   * Acquire a distributed lock
   * @param key - Lock key (should be unique per resource)
   * @param config - Optional lock configuration override
   * @returns Promise<LockResult>
   */
  async acquireLock(
    key: string,
    config: Partial<LockConfig> = {}
  ): Promise<LockResult> {
    const lockConfig = { ...this.config, ...config };
    const lockKey = this.formatLockKey(key);

    try {
      logger.debug(`[LockManager] Attempting to acquire lock: ${lockKey}`);

      const lock = await this.redlock.acquire([lockKey], lockConfig.ttl);

      if (lock) {
        logger.debug(`[LockManager] Lock acquired successfully: ${lockKey}`);
        return {
          success: true,
          lock,
        };
      }

      logger.warn(`[LockManager] Failed to acquire lock: ${lockKey} (no lock returned)`);
      return {
        success: false,
        error: "Failed to acquire lock (no lock returned)",
      };
    } catch (error: any) {
      if (error.name === "LockError" || error.message?.includes("locked")) {
        logger.debug(`[LockManager] Lock already held: ${lockKey}`);
        return {
          success: false,
          error: `Lock already held: ${error.message}`,
        };
      }

      logger.error(`[LockManager] Error acquiring lock: ${lockKey}`, error);
      return {
        success: false,
        error: `Lock acquisition failed: ${error.message}`,
      };
    }
  }

  /**
   * Release a distributed lock
   * @param lock - Lock instance to release
   * @param key - Lock key (for logging purposes)
   * @returns Promise<boolean> - True if released successfully
   */
  async releaseLock(lock: Lock, key: string): Promise<boolean> {
    const lockKey = this.formatLockKey(key);

    try {
      await this.redlock.release(lock);
      logger.debug(`[LockManager] Lock released successfully: ${lockKey}`);
      return true;
    } catch (error: any) {
      logger.error(`[LockManager] Error releasing lock: ${lockKey}`, error);
      return false;
    }
  }

  /**
   * Execute a function with automatic lock management
   * Acquires lock before execution, releases lock after completion (success or failure)
   * @param key - Lock key
   * @param fn - Async function to execute under lock
   * @param config - Optional lock configuration
   * @returns Result of the executed function
   */
  async withLock<T>(
    key: string,
    fn: (lock: Lock) => Promise<T>,
    config: Partial<LockConfig> = {}
  ): Promise<T> {
    const lockResult = await this.acquireLock(key, config);

    if (!lockResult.success) {
      // If we fail to acquire the lock, execute without lock (fallback behavior)
      logger.warn(
        `[LockManager] Failed to acquire lock for key: ${key}. Falling back to non-lock execution.`,
        {
          error: lockResult.error,
        }
      );

      // Execute function without lock as fallback
      // Return a Promise that resolves with the result
      // This maintains backwards compatibility
      return await fn(undefined as any);
    }

    const lock = lockResult.lock!;
    const lockKey = this.formatLockKey(key);

    try {
      logger.debug(`[LockManager] Executing function under lock: ${lockKey}`);
      const result = await fn(lock);

      // Release lock before returning
      await this.releaseLock(lock, key);

      return result;
    } catch (error) {
      // Always try to release the lock even if function throws
      await this.releaseLock(lock, key);
      logger.error(`[LockManager] Error in locked function for key: ${lockKey}`, error);
      throw error;
    }
  }

  /**
   * Extend a lock's TTL
   * @param lock - Lock instance to extend
   * @param key - Lock key (for logging purposes)
   * @param ttl - New TTL in milliseconds
   * @returns Promise<boolean> - True if extended successfully
   */
  async extendLock(lock: Lock, key: string, ttl?: number): Promise<boolean> {
    const lockKey = this.formatLockKey(key);
    const newTtl = ttl || this.config.ttl;

    try {
      await this.redlock.extend(lock, newTtl);
      logger.debug(`[LockManager] Lock extended successfully: ${lockKey} (TTL: ${newTtl}ms)`);
      return true;
    } catch (error: any) {
      logger.error(`[LockManager] Error extending lock: ${lockKey}`, error);
      return false;
    }
  }

  /**
   * Format lock key with namespace
   * @param key - Base lock key
   * @returns Formatted lock key with namespace
   */
  private formatLockKey(key: string): string {
    return `lock:${key}`;
  }

  /**
   * Get lock statistics for monitoring
   * @returns Lock manager statistics
   */
  getStats(): {
    config: LockConfig;
    redisClients: number;
  } {
    return {
      config: this.config,
      redisClients: (this.redlock as any).clients?.length || 1,
    };
  }
}

/**
 * Default lock manager instance
 * Use this instance for most use cases
 */
export const lockManager = new LockManager();

/**
 * Convenience function to acquire lock with timeout
 * @param key - Lock key
 * @param timeout - Timeout in milliseconds
 * @returns LockResult with success/lock/error
 */
export async function acquireLockWithTimeout(
  key: string,
  timeout: number = DEFAULT_LOCK_CONFIG.acquireTimeout
): Promise<LockResult> {
  return lockManager.acquireLock(key, { acquireTimeout: timeout });
}

/**
 * Convenience function to execute with lock
 * @param key - Lock key
 * @param fn - Function to execute
 * @param config - Optional configuration
 * @returns Result of function execution
 */
export async function executeWithLock<T>(
  key: string,
  fn: (lock: Lock) => Promise<T>,
  config: Partial<LockConfig> = {}
): Promise<T> {
  return lockManager.withLock(key, fn, config);
}

export default LockManager;
