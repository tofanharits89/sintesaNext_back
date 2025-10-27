import { RateLimitCore, RateLimitResult } from './RateLimitCore.js';
import { BlockManager, BlockStatus } from './BlockManager.js';

/**
 * User status result
 */
export interface UserStatus {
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
 * Status Tracker
 * Tracks user rate limit status, counters, and timestamps
 */
export class StatusTracker {
  private rateLimitCore: RateLimitCore;
  private blockManager: BlockManager;

  constructor(rateLimitCore: RateLimitCore, blockManager: BlockManager) {
    // Accept dependencies via constructor for testability
    this.rateLimitCore = rateLimitCore;
    this.blockManager = blockManager;
  }

  /**
   * Get user's current rate limit status
   */
  async getUserStatus(userId: string): Promise<UserStatus> {
    try {
      const [blockStatus, messageLimit, typingLimit] = await Promise.all([
        this.blockManager.isBlocked(userId),
        this.rateLimitCore.checkMessageRateLimit(userId),
        this.rateLimitCore.checkTypingRateLimit(userId)
      ]);

      return {
        blocked: blockStatus.blocked,
        blockReason: blockStatus.reason,
        blockExpiresAt: blockStatus.expiresAt,
        messageLimits: {
          current: messageLimit.current || 0,
          max: messageLimit.limit || this.rateLimitCore.getLimits().messages.max,
          resetTime: messageLimit.resetTime
        },
        typingAllowed: typingLimit.allowed
      };
    } catch (error) {
      // Fallback to safe defaults on error
      return {
        blocked: false,
        messageLimits: { current: 0, max: this.rateLimitCore.getLimits().messages.max },
        typingAllowed: true
      };
    }
  }
}
