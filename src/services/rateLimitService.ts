// Import types for backward compatibility
import type {
  RateLimitConfig,
  RateLimits,
  RateLimitResult,
  SpamCheckResult,
  PenaltyResult,
  BlockStatus,
  UserStatus,
  ClearPenaltiesResult
} from './rate-limiting/types.js';

// Re-export types for backward compatibility
export type {
  RateLimitConfig,
  RateLimits,
  RateLimitResult,
  SpamCheckResult,
  PenaltyResult,
  BlockStatus,
  UserStatus,
  ClearPenaltiesResult
};

// Import the facade service
import { AdvancedRateLimiter as RateLimiterFacade } from './rate-limiting/AdvancedRateLimiter.js';

/**
 * Advanced Rate Limiting Service
 * Implements multiple rate limiting strategies and spam detection
 *
 * This is a facade that composes focused modules:
 * - RateLimitCore: Pure rate limiting logic
 * - SpamDetectionService: Spam detection separately
 * - BlockManager: Blocking logic separately
 * - StatusTracker: User status separately
 */
export class AdvancedRateLimiter {
  private facade: RateLimiterFacade;

  constructor() {
    // Initialize the facade which composes all services
    this.facade = new RateLimiterFacade();
  }

  /**
   * Expose Redis client (read-only) for middleware utilities
   */
  public get client(): any | null {
    return this.facade.client;
  }

  /**
   * Check if user is within rate limits for message sending
   */
  async checkMessageRateLimit(userId: string): Promise<RateLimitResult> {
    return this.facade.checkMessageRateLimit(userId);
  }

  /**
   * Check for spam patterns in user messages
   */
  async checkSpam(userId: string, content: string): Promise<SpamCheckResult> {
    return this.facade.checkSpam(userId, content);
  }

  /**
   * Apply penalty to user for violations
   */
  async applyPenalty(userId: string, type: string): Promise<PenaltyResult> {
    return this.facade.applyPenalty(userId, type);
  }

  /**
   * Check if user is currently blocked
   */
  async isBlocked(userId: string): Promise<BlockStatus> {
    return this.facade.isBlocked(userId);
  }

  /**
   * Check typing rate limit
   */
  async checkTypingRateLimit(userId: string): Promise<RateLimitResult> {
    return this.facade.checkTypingRateLimit(userId);
  }

  /**
   * Check connection rate limit
   */
  async checkConnectionRateLimit(userId: string, ip: string): Promise<RateLimitResult> {
    return this.facade.checkConnectionRateLimit(userId, ip);
  }

  /**
   * Get user's current rate limit status
   */
  async getUserStatus(userId: string): Promise<UserStatus> {
    return this.facade.getUserStatus(userId);
  }

  /**
   * Clear penalties for a user (admin function)
   */
  async clearPenalties(userId: string): Promise<ClearPenaltiesResult> {
    return this.facade.clearPenalties(userId);
  }

  /**
   * Cleanup expired data
   */
  async cleanup(): Promise<void> {
    return this.facade.cleanup();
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
