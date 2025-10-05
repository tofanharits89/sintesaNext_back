import Redis from 'ioredis';
import logger from '../config/logger.js';

/**
 * Rate limit configuration interface
 */
interface RateLimitConfig {
  window: number;
  max: number;
  blockDuration: number;
}

/**
 * Rate limit configurations
 */
interface RateLimits {
  messages: RateLimitConfig;
  typing: RateLimitConfig;
  connections: RateLimitConfig;
}

/**
 * Rate limit check result
 */
interface RateLimitResult {
  allowed: boolean;
  current?: number;
  limit?: number;
  resetTime?: number;
  reason?: string;
}

/**
 * Spam check result
 */
interface SpamCheckResult {
  isSpam: boolean;
  reason?: string;
  duplicateCount?: number;
  length?: number;
  score?: number;
}

/**
 * Penalty result
 */
interface PenaltyResult {
  blocked: boolean;
  duration: number;
  count: number;
}

/**
 * Block status result
 */
interface BlockStatus {
  blocked: boolean;
  reason?: string;
  expiresAt?: number;
  expiresIn?: number;
  count?: number;
}

/**
 * User status result
 */
interface UserStatus {
  blocked: boolean;
  blockReason?: string;
  blockExpiresAt?: number;
  messageLimits: {
    current: number;
    max: number;
    resetTime?: number;
  };
  typingAllowed: boolean;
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
 * Block data structure
 */
interface BlockData {
  type: string;
  appliedAt: number;
  duration: number;
  count: number;
  expiresAt?: number;
}

/**
 * Clear penalties result
 */
interface ClearPenaltiesResult {
  success: boolean;
  error?: string;
}

/**
 * Advanced Rate Limiting Service
 * Implements multiple rate limiting strategies and spam detection
 */
export class AdvancedRateLimiter {
  private redis: any | null;
  private redisAvailable: boolean;
  private memoryStore: Map<string, any>;
  private limits: RateLimits;

  constructor() {
    try {
      this.redis = new (Redis as any)(process.env.REDIS_URL || 'redis://localhost:6379', {
        lazyConnect: true,
        maxRetriesPerRequest: 3,
        connectTimeout: 5000,
      });

      this.redis.on('error', (err: Error) => {
        logger.warn('Redis connection error, falling back to in-memory rate limiting', { error: err.message });
        this.redisAvailable = false;
      });

      this.redis.on('connect', () => {
        logger.info('Redis connected successfully');
        this.redisAvailable = true;
      });

      this.redisAvailable = false;
    } catch (error: any) {
      logger.warn('Redis initialization failed, using in-memory fallback', { error: error.message });
      this.redis = null;
      this.redisAvailable = false;
    }

    // In-memory fallback for when Redis is not available
    this.memoryStore = new Map();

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
   * Expose Redis client (read-only) for middleware utilities
   */
  public get client(): any | null {
    return this.redis;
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
      const windowStart = Math.floor(now / (this.limits.messages.window * 1000)) * (this.limits.messages.window * 1000);
      
      const key = `rate_limit:messages:${userId}:${windowStart}`;
      const current = await this.redis!.incr(key);
      
      if (current === 1) {
        await this.redis!.expire(key, this.limits.messages.window);
      }
      
      if (current > this.limits.messages.max) {
        // Apply penalty
        await this.applyPenalty(userId, 'rate_limit_messages');
        
        return {
          allowed: false,
          resetTime: windowStart + (this.limits.messages.window * 1000),
          current,
          limit: this.limits.messages.max
        };
      }
      
      return {
        allowed: true,
        current,
        limit: this.limits.messages.max,
        resetTime: windowStart + (this.limits.messages.window * 1000)
      };
    } catch (error) {
      logger.error('Error checking message rate limit:', error);
      // Fallback to memory-based rate limiting
      return this._checkMessageRateLimitMemory(userId);
    }
  }

  /**
   * Memory-based rate limiting fallback
   */
  private _checkMessageRateLimitMemory(userId: string): RateLimitResult {
    const now = Date.now();
    const windowStart = Math.floor(now / (this.limits.messages.window * 1000)) * (this.limits.messages.window * 1000);
    const key = `messages:${userId}:${windowStart}`;
    
    if (!this.memoryStore.has(key)) {
      this.memoryStore.set(key, { count: 1, expires: windowStart + (this.limits.messages.window * 1000) });
      
      // Clean up expired entries
      setTimeout(() => {
        this.memoryStore.delete(key);
      }, this.limits.messages.window * 1000);
      
      return {
        allowed: true,
        current: 1,
        limit: this.limits.messages.max,
        resetTime: windowStart + (this.limits.messages.window * 1000)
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
   * Check for spam patterns in user messages
   */
  async checkSpam(userId: string, content: string): Promise<SpamCheckResult> {
    if (!this.redisAvailable) {
      return this._checkSpamMemory(userId, content);
    }
    
    try {
      const recentKey = `recent_messages:${userId}`;
      const recentMessages = await this.redis!.lrange(recentKey, 0, 9); // Last 10 messages
      
      // Check for duplicate content
      const duplicateCount = recentMessages.filter((msg: string) => msg === content).length;
      
      // Check for rapid identical messages (spam pattern)
      // Only flag as spam if there are 5+ identical messages (much more reasonable)
      if (duplicateCount >= 5) {
        await this.applyPenalty(userId, 'spam_duplicate');
        return {
          isSpam: true,
          reason: 'duplicate_content',
          duplicateCount
        };
      }
      
      // Check for excessive length (potential spam)
      if (content.length > 2000) {
        await this.applyPenalty(userId, 'spam_length');
        return {
          isSpam: true,
          reason: 'excessive_length',
          length: content.length
        };
      }
      
      // Check for suspicious patterns (URLs, repeated characters, etc.)
      const suspiciousPatterns = [
        /https?:\/\/[^\s]+/gi, // URLs
        /(.)\1{10,}/g,         // Repeated characters (11+ times)
        /[A-Z]{20,}/g,         // Excessive caps
        /\b(buy|sell|click|free|money|prize|winner|congratulations)\b/gi // Spam keywords
      ];
      
      let suspiciousScore = 0;
      for (const pattern of suspiciousPatterns) {
        const matches = content.match(pattern);
        if (matches) {
          suspiciousScore += matches.length;
        }
      }
      
      if (suspiciousScore >= 3) {
        await this.applyPenalty(userId, 'spam_suspicious');
        return {
          isSpam: true,
          reason: 'suspicious_content',
          score: suspiciousScore
        };
      }
      
      // Add current message to recent list
      await this.redis!.lpush(recentKey, content);
      await this.redis!.ltrim(recentKey, 0, 9); // Keep only last 10
      await this.redis!.expire(recentKey, 300); // 5 minute TTL
      
      return { isSpam: false };
    } catch (error) {
      logger.error('Error checking spam:', error);
      // Fallback to memory-based spam detection
      return this._checkSpamMemory(userId, content);
    }
  }

  /**
   * Memory-based spam detection fallback
   */
  private _checkSpamMemory(userId: string, content: string): SpamCheckResult {
    const key = `recent:${userId}`;
    
    if (!this.memoryStore.has(key)) {
      this.memoryStore.set(key, []);
      
      // Clean up after 5 minutes
      setTimeout(() => {
        this.memoryStore.delete(key);
      }, 300000);
    }
    
    const recentMessages = this.memoryStore.get(key) as string[];
    
    // Check for duplicate content
    const duplicateCount = recentMessages.filter(msg => msg === content).length;
    
    // Only flag as spam if there are 5+ identical messages (much more reasonable)
    if (duplicateCount >= 5) {
      return {
        isSpam: true,
        reason: 'duplicate_content',
        duplicateCount
      };
    }
    
    // Check for excessive length
    if (content.length > 2000) {
      return {
        isSpam: true,
        reason: 'excessive_length',
        length: content.length
      };
    }
    
    // Add current message to recent list
    recentMessages.push(content);
    if (recentMessages.length > 10) {
      recentMessages.shift(); // Keep only last 10
    }
    
    return { isSpam: false };
  }

  /**
   * Apply penalty to user for violations
   */
  async applyPenalty(userId: string, type: string): Promise<PenaltyResult> {
    if (!this.redisAvailable) {
      return this._applyPenaltyMemory(userId, type);
    }
    
    try {
      const penaltyKey = `penalty:${type}:${userId}`;
      const current = await this.redis!.incr(penaltyKey);
      
      // Exponential backoff for penalties
      const baseDuration = this.getPenaltyBaseDuration(type);
      const penaltyDuration = Math.min(Math.pow(2, current - 1) * baseDuration, 3600); // Max 1 hour
      
      await this.redis!.expire(penaltyKey, penaltyDuration);
      
      // Block user temporarily
      const blockKey = `blocked:${userId}`;
      const existingBlock = await this.redis!.get(blockKey);
      
      if (!existingBlock || this.shouldExtendBlock(type, existingBlock)) {
        await this.redis!.setex(blockKey, penaltyDuration, JSON.stringify({
          type,
          appliedAt: Date.now(),
          duration: penaltyDuration,
          count: current
        }));
      }
      
      logger.warn(`Applied penalty to user ${userId}`, {
        type,
        count: current,
        duration: penaltyDuration
      });
      
      return {
        blocked: true,
        duration: penaltyDuration,
        count: current
      };
    } catch (error) {
      logger.error('Error applying penalty:', error);
      return this._applyPenaltyMemory(userId, type);
    }
  }

  /**
   * Memory-based penalty application fallback
   */
  private _applyPenaltyMemory(userId: string, type: string): PenaltyResult {
    const penaltyKey = `penalty:${type}:${userId}`;
    const blockKey = `blocked:${userId}`;
    
    let current = 1;
    if (this.memoryStore.has(penaltyKey)) {
      current = (this.memoryStore.get(penaltyKey) as MemoryEntry).count + 1;
    }
    
    const baseDuration = this.getPenaltyBaseDuration(type);
    const penaltyDuration = Math.min(Math.pow(2, current - 1) * baseDuration, 3600); // Max 1 hour
    const expiresAt = Date.now() + (penaltyDuration * 1000);
    
    // Store penalty info
    this.memoryStore.set(penaltyKey, {
      count: current,
      expiresAt
    });
    
    // Block user
    this.memoryStore.set(blockKey, {
      type,
      appliedAt: Date.now(),
      duration: penaltyDuration,
      count: current,
      expiresAt
    });
    
    // Clean up after expiration
    setTimeout(() => {
      this.memoryStore.delete(penaltyKey);
      this.memoryStore.delete(blockKey);
    }, penaltyDuration * 1000);
    
    logger.warn(`Applied penalty to user ${userId}`, {
      type,
      count: current,
      duration: penaltyDuration
    });
    
    return {
      blocked: true,
      duration: penaltyDuration,
      count: current
    };
  }

  /**
   * Check if user is currently blocked
   */
  async isBlocked(userId: string): Promise<BlockStatus> {
    if (!this.redisAvailable) {
      return this._isBlockedMemory(userId);
    }
    
    try {
      const blockKey = `blocked:${userId}`;
      const blockData = await this.redis!.get(blockKey);
      
      if (blockData) {
        const block = JSON.parse(blockData) as BlockData;
        const ttl = await this.redis!.ttl(blockKey);
        
        return {
          blocked: true,
          reason: block.type,
          expiresAt: Date.now() + (ttl * 1000),
          expiresIn: ttl,
          count: block.count
        };
      }
      
      return { blocked: false };
    } catch (error) {
      logger.error('Error checking if user is blocked:', error);
      return this._isBlockedMemory(userId);
    }
  }

  /**
   * Memory-based block checking fallback
   */
  private _isBlockedMemory(userId: string): BlockStatus {
    const key = `blocked:${userId}`;
    
    if (!this.memoryStore.has(key)) {
      return { blocked: false };
    }
    
    const blockData = this.memoryStore.get(key) as BlockData;
    const now = Date.now();
    
    if (blockData.expiresAt && now > blockData.expiresAt) {
      this.memoryStore.delete(key);
      return { blocked: false };
    }
    
    return {
      blocked: true,
      reason: blockData.type,
      expiresAt: blockData.expiresAt,
      expiresIn: blockData.expiresAt ? Math.ceil((blockData.expiresAt - now) / 1000) : undefined,
      count: blockData.count
    };
  }

  /**
   * Check typing rate limit
   */
  async checkTypingRateLimit(userId: string): Promise<RateLimitResult> {
    try {
      const now = Date.now();
      const windowStart = Math.floor(now / (this.limits.typing.window * 1000)) * (this.limits.typing.window * 1000);
      
      const key = `rate_limit:typing:${userId}:${windowStart}`;
      const current = await this.redis!.incr(key);
      
      if (current === 1) {
        await this.redis!.expire(key, this.limits.typing.window);
      }
      
      if (current > this.limits.typing.max) {
        return {
          allowed: false,
          resetTime: windowStart + (this.limits.typing.window * 1000)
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
      const windowStart = Math.floor(now / (this.limits.connections.window * 1000)) * (this.limits.connections.window * 1000);
      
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
        await this.applyPenalty(userId, 'rate_limit_connections');
        
        return {
          allowed: false,
          reason: userCount > userLimit ? 'user_limit' : 'ip_limit',
          resetTime: windowStart + (this.limits.connections.window * 1000)
        };
      }
      
      return { allowed: true };
    } catch (error) {
      logger.error('Error checking connection rate limit:', error);
      return { allowed: true };
    }
  }

  /**
   * Get user's current rate limit status
   */
  async getUserStatus(userId: string): Promise<UserStatus> {
    try {
      const [blockStatus, messageLimit, typingLimit] = await Promise.all([
        this.isBlocked(userId),
        this.checkMessageRateLimit(userId),
        this.checkTypingRateLimit(userId)
      ]);
      
      return {
        blocked: blockStatus.blocked,
        blockReason: blockStatus.reason,
        blockExpiresAt: blockStatus.expiresAt,
        messageLimits: {
          current: messageLimit.current || 0,
          max: messageLimit.limit || this.limits.messages.max,
          resetTime: messageLimit.resetTime
        },
        typingAllowed: typingLimit.allowed
      };
    } catch (error) {
      logger.error('Error getting user status:', error);
      return {
        blocked: false,
        messageLimits: { current: 0, max: this.limits.messages.max },
        typingAllowed: true
      };
    }
  }

  /**
   * Clear penalties for a user (admin function)
   */
  async clearPenalties(userId: string): Promise<ClearPenaltiesResult> {
    try {
      if (!this.redisAvailable) {
        // Clear from memory store
        const keysToDelete: string[] = [];
        for (const key of this.memoryStore.keys()) {
          if (key.includes(userId)) {
            keysToDelete.push(key);
          }
        }
        keysToDelete.forEach(key => this.memoryStore.delete(key));
        logger.info(`Cleared ${keysToDelete.length} penalty keys from memory for user ${userId}`);
        return { success: true };
      }

      const keys = await this.redis!.keys(`penalty:*:${userId}`);
      const recentKey = `recent_messages:${userId}`;
      keys.push(`blocked:${userId}`, recentKey);
      
      if (keys.length > 0) {
        await this.redis!.del(...keys);
      }
      
      logger.info(`Cleared penalties for user ${userId}`);
      return { success: true };
    } catch (error: any) {
      logger.error('Error clearing penalties:', error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Get penalty base duration based on type
   */
  getPenaltyBaseDuration(type: string): number {
    const durations: Record<string, number> = {
      'rate_limit_messages': 300,    // 5 minutes
      'rate_limit_connections': 900, // 15 minutes
      'spam_duplicate': 600,         // 10 minutes
      'spam_length': 300,            // 5 minutes
      'spam_suspicious': 1800        // 30 minutes
    };
    
    return durations[type] || 300;
  }

  /**
   * Determine if block should be extended
   */
  shouldExtendBlock(newType: string, existingBlockData: string): boolean {
    try {
      const existing = JSON.parse(existingBlockData) as BlockData;
      const severityOrder = [
        'rate_limit_messages',
        'rate_limit_connections', 
        'spam_duplicate',
        'spam_length',
        'spam_suspicious'
      ];
      
      const newSeverity = severityOrder.indexOf(newType);
      const existingSeverity = severityOrder.indexOf(existing.type);
      
      return newSeverity > existingSeverity;
    } catch {
      return true;
    }
  }

  /**
   * Cleanup expired data
   */
  async cleanup(): Promise<void> {
    try {
      // This is handled automatically by Redis TTL, but we can add manual cleanup if needed
      logger.debug('Rate limiter cleanup completed');
    } catch (error) {
      logger.error('Error during rate limiter cleanup:', error);
    }
  }
}

// Lazy singleton instance to ensure environment variables are loaded first
let _rateLimiter: AdvancedRateLimiter | null = null;
export const rateLimiter = new Proxy({} as AdvancedRateLimiter, {
  get(target, prop) {
    if (!_rateLimiter) {
      _rateLimiter = new AdvancedRateLimiter();
    }
    return (_rateLimiter as any)[prop];
  }
});