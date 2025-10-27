import logger from '../../config/logger.js';

/**
 * Spam check result
 */
export interface SpamCheckResult {
  isSpam: boolean;
  reason?: string;
  duplicateCount?: number;
  length?: number;
  score?: number;
}

/**
 * Spam Detection Service
 * Handles pattern analysis, heuristics, and spam detection logic
 */
export class SpamDetectionService {
  private redis: any | null;
  private redisAvailable: boolean;
  private memoryStore: Map<string, any>;

  // Suspicious patterns for content analysis
  private suspiciousPatterns = [
    /https?:\/\/[^\s]+/gi, // URLs
    /(.)\1{10,}/g,         // Repeated characters (11+ times)
    /[A-Z]{20,}/g,         // Excessive caps
    /\b(buy|sell|click|free|money|prize|winner|congratulations)\b/gi // Spam keywords
  ];

  constructor(redisClient?: any | null, existingMemoryStore?: Map<string, any>) {
    // Accept dependencies via constructor for testability
    this.redis = redisClient || null;
    this.redisAvailable = this.redis !== null;
    this.memoryStore = existingMemoryStore || new Map();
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
        return {
          isSpam: true,
          reason: 'duplicate_content',
          duplicateCount
        };
      }

      // Check for excessive length (potential spam)
      if (content.length > 2000) {
        return {
          isSpam: true,
          reason: 'excessive_length',
          length: content.length
        };
      }

      // Check for suspicious patterns (URLs, repeated characters, etc.)
      const suspiciousScore = this.calculateSuspiciousScore(content);

      if (suspiciousScore >= 3) {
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
   * Calculate suspicious score based on content patterns
   */
  private calculateSuspiciousScore(content: string): number {
    let suspiciousScore = 0;
    for (const pattern of this.suspiciousPatterns) {
      const matches = content.match(pattern);
      if (matches) {
        suspiciousScore += matches.length;
      }
    }
    return suspiciousScore;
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
   * Check if Redis is available
   */
  isRedisAvailable(): boolean {
    return this.redisAvailable;
  }
}
