import Redis from 'ioredis';
import logger from '../../config/logger.js';

import { RateLimitCore } from './RateLimitCore.js';
import { SpamDetectionService } from './SpamDetectionService.js';
import { BlockManager } from './BlockManager.js';
import { StatusTracker, UserStatus } from './StatusTracker.js';

import type {
  RateLimitConfig,
  RateLimits,
  RateLimitResult,
  SpamCheckResult,
  PenaltyResult,
  BlockStatus,
  ClearPenaltiesResult
} from './types.js';

/**
 * Advanced Rate Limiting Service Facade
 * Composes all rate limiting services while maintaining the original API
 */
export class AdvancedRateLimiter {
  private redis: any | null;
  private redisAvailable: boolean;
  private memoryStore: Map<string, any>;

  // Composed services
  private rateLimitCore: RateLimitCore;
  private spamDetectionService: SpamDetectionService;
  private blockManager: BlockManager;
  private statusTracker: StatusTracker;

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

    // Initialize composed services with shared dependencies
    this.rateLimitCore = new RateLimitCore(this.redis, this.memoryStore);
    this.spamDetectionService = new SpamDetectionService(this.redis, this.memoryStore);
    this.blockManager = new BlockManager(this.redis, this.memoryStore);
    this.statusTracker = new StatusTracker(this.rateLimitCore, this.blockManager);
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
    const result = await this.rateLimitCore.checkMessageRateLimit(userId);

    // Apply penalty if rate limit exceeded
    if (!result.allowed) {
      await this.blockManager.applyPenalty(userId, 'rate_limit_messages');
    }

    return result;
  }

  /**
   * Check for spam patterns in user messages
   */
  async checkSpam(userId: string, content: string): Promise<SpamCheckResult> {
    const result = await this.spamDetectionService.checkSpam(userId, content);

    // Apply penalty if spam detected
    if (result.isSpam) {
      const penaltyType = result.reason === 'duplicate_content'
        ? 'spam_duplicate'
        : result.reason === 'excessive_length'
        ? 'spam_length'
        : 'spam_suspicious';
      await this.blockManager.applyPenalty(userId, penaltyType);
    }

    return result;
  }

  /**
   * Apply penalty to user for violations
   */
  async applyPenalty(userId: string, type: string): Promise<PenaltyResult> {
    return this.blockManager.applyPenalty(userId, type);
  }

  /**
   * Check if user is currently blocked
   */
  async isBlocked(userId: string): Promise<BlockStatus> {
    return this.blockManager.isBlocked(userId);
  }

  /**
   * Check typing rate limit
   */
  async checkTypingRateLimit(userId: string): Promise<RateLimitResult> {
    return this.rateLimitCore.checkTypingRateLimit(userId);
  }

  /**
   * Check connection rate limit
   */
  async checkConnectionRateLimit(userId: string, ip: string): Promise<RateLimitResult> {
    const result = await this.rateLimitCore.checkConnectionRateLimit(userId, ip);

    // Apply penalty if connection limit exceeded
    if (!result.allowed) {
      await this.blockManager.applyPenalty(userId, 'rate_limit_connections');
    }

    return result;
  }

  /**
   * Get user's current rate limit status
   */
  async getUserStatus(userId: string): Promise<UserStatus> {
    return this.statusTracker.getUserStatus(userId);
  }

  /**
   * Clear penalties for a user (admin function)
   */
  async clearPenalties(userId: string): Promise<ClearPenaltiesResult> {
    const result = await this.blockManager.clearPenalties(userId);
    return {
      success: result.success,
      error: result.error
    };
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

// Re-export interfaces for backward compatibility
export type {
  RateLimitConfig,
  RateLimits,
  RateLimitResult,
  SpamCheckResult,
  PenaltyResult,
  BlockStatus,
  UserStatus
};
