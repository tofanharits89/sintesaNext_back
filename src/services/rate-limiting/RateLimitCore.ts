import Redis from 'ioredis';
import logger from '../../config/logger.js';

/**
 * Rate limit configuration interface
 */
export interface RateLimitConfig {
  window: number;
  max: number;
  blockDuration: number;
}

/**
 * Rate limit configurations
 */
export interface RateLimits {
  messages: RateLimitConfig;
  typing: RateLimitConfig;
  connections: RateLimitConfig;
}

/**
 * Rate limit check result
 */
export interface RateLimitResult {
  allowed: boolean;
  current?: number;
  limit?: number;
  resetTime?: number;
  reason?: string;
}

/**
 * Memory store entry for rate limiting
 */
interface MemoryEntry {
  count: number;
  expires?: number;
  expiresAt?: number;
}

/**
 * Pure Rate Limiting Core Logic
 * Handles window calculation, counter management, and rate limit enforcement
 */
export class RateLimitCore {
  private redis: any | null;
  private redisAvailable: boolean;
  private memoryStore: Map<string, any>;
  private limits: RateLimits;

  constructor(redisClient?: any | null, existingMemoryStore?: Map<string, any>) {
    // Accept dependencies via constructor for testability
    this.redis = redisClient || null;
    this.redisAvailable = this.redis !== null;
    this.memoryStore = existingMemoryStore || new Map();

    // Rate limit configurations
    this.limits = {
      messages: {
        window: 60, // 1 minute
        max: 60,    // 60 messages per minute (1 per second average)
        blockDuration: 180 // 3 minutes block
      },
      typing: {
        window: 10, // 10 seconds
        max: 100,   // 100 typing events per 10 seconds
        blockDuration: 60 // 1 minute block
      },
      connections: {
        window: 300, // 5 minutes
        max: 10,     // 10 connection attempts per 5 minutes
        blockDuration: 900 // 15 minutes block
      }
    };
  }

  /**
   * Calculate window start timestamp for rate limiting
   */
  private calculateWindowStart(windowMs: number): number {
    const now = Date.now();
    return Math.floor(now / windowMs) * windowMs;
  }

  /**
   * Check if user is within rate limits for message sending
   */
  async checkMessageRateLimit(userId: string): Promise<RateLimitResult> {
    if (!this.redisAvailable) {
      return this._checkMessageRateLimitMemory(userId);
    }

    try {
      const now = Date.now();
      const windowMs = this.limits.messages.window * 1000;
      const windowStart = this.calculateWindowStart(windowMs);

      const key = `rate_limit:messages:${userId}:${windowStart}`;
      const current = await this.redis.incr(key);

      if (current === 1) {
        await this.redis.expire(key, this.limits.messages.window);
      }

      if (current > this.limits.messages.max) {
        return {
          allowed: false,
          resetTime: windowStart + windowMs,
          current,
          limit: this.limits.messages.max
        };
      }

      return {
        allowed: true,
        current,
        limit: this.limits.messages.max,
        resetTime: windowStart + windowMs
      };
    } catch (error) {
      logger.error('Error checking message rate limit:', error);
      return this._checkMessageRateLimitMemory(userId);
    }
  }

  /**
   * Memory-based message rate limiting fallback
   */
  private _checkMessageRateLimitMemory(userId: string): RateLimitResult {
    const now = Date.now();
    const windowMs = this.limits.messages.window * 1000;
    const windowStart = this.calculateWindowStart(windowMs);
    const key = `messages:${userId}:${windowStart}`;

    if (!this.memoryStore.has(key)) {
      this.memoryStore.set(key, { count: 1, expires: windowStart + windowMs });

      // Clean up expired entries
      setTimeout(() => {
        this.memoryStore.delete(key);
      }, windowMs);

      return {
        allowed: true,
        current: 1,
        limit: this.limits.messages.max,
        resetTime: windowStart + windowMs
      };
    }

    const entry = this.memoryStore.get(key) as MemoryEntry;
    entry.count++;

    if (entry.count > this.limits.messages.max) {
      return {
        allowed: false,
        resetTime: entry.expires,
        current: entry.count,
        limit: this.limits.messages.max
      };
    }

    return {
      allowed: true,
      current: entry.count,
      limit: this.limits.messages.max,
      resetTime: entry.expires
    };
  }

  /**
   * Check typing rate limit
   */
  async checkTypingRateLimit(userId: string): Promise<RateLimitResult> {
    try {
      const now = Date.now();
      const windowMs = this.limits.typing.window * 1000;
      const windowStart = this.calculateWindowStart(windowMs);

      const key = `rate_limit:typing:${userId}:${windowStart}`;
      const current = await this.redis!.incr(key);

      if (current === 1) {
        await this.redis!.expire(key, this.limits.typing.window);
      }

      if (current > this.limits.typing.max) {
        return {
          allowed: false,
          resetTime: windowStart + windowMs
        };
      }

      return { allowed: true };
    } catch (error) {
      logger.error('Error checking typing rate limit:', error);
      return { allowed: true };
    }
  }

  /**
   * Check connection rate limit
   */
  async checkConnectionRateLimit(userId: string, ip: string): Promise<RateLimitResult> {
    try {
      const now = Date.now();
      const windowMs = this.limits.connections.window * 1000;
      const windowStart = this.calculateWindowStart(windowMs);

      // Check both user-based and IP-based limits
      const userKey = `rate_limit:connections:user:${userId}:${windowStart}`;
      const ipKey = `rate_limit:connections:ip:${ip}:${windowStart}`;

      const [userCount, ipCount] = await Promise.all([
        this.redis!.incr(userKey),
        this.redis!.incr(ipKey)
      ]);

      // Set expiration for new keys
      if (userCount === 1) {
        await this.redis!.expire(userKey, this.limits.connections.window);
      }
      if (ipCount === 1) {
        await this.redis!.expire(ipKey, this.limits.connections.window);
      }

      const userLimit = this.limits.connections.max;
      const ipLimit = this.limits.connections.max * 3; // Allow more connections per IP

      if (userCount > userLimit || ipCount > ipLimit) {
        return {
          allowed: false,
          reason: userCount > userLimit ? 'user_limit' : 'ip_limit',
          resetTime: windowStart + windowMs
        };
      }

      return { allowed: true };
    } catch (error) {
      logger.error('Error checking connection rate limit:', error);
      return { allowed: true };
    }
  }

  /**
   * Get rate limit configuration
   */
  getLimits(): RateLimits {
    return this.limits;
  }

  /**
   * Check if Redis is available
   */
  isRedisAvailable(): boolean {
    return this.redisAvailable;
  }

  /**
   * Get Redis client for external use
   */
  getRedisClient(): any | null {
    return this.redis;
  }
}
