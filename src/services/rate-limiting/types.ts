// Re-export all interfaces for backward compatibility

export type {
  RateLimitConfig,
  RateLimits,
  RateLimitResult
} from './RateLimitCore.js';

export type {
  SpamCheckResult
} from './SpamDetectionService.js';

export type {
  PenaltyResult,
  BlockStatus,
  BlockData
} from './BlockManager.js';

export type {
  UserStatus
} from './StatusTracker.js';

/**
 * Clear penalties result
 */
export interface ClearPenaltiesResult {
  success: boolean;
  error?: string;
}
