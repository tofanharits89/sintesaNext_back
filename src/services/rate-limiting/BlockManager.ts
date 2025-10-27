import logger from '../../config/logger.js';

/**
 * Penalty result
 */
export interface PenaltyResult {
  blocked: boolean;
  duration: number;
  count: number;
}

/**
 * Block status result
 */
export interface BlockStatus {
  blocked: boolean;
  reason?: string;
  expiresAt?: number;
  expiresIn?: number;
  count?: number;
}

/**
 * Block data structure
 */
export interface BlockData {
  type: string;
  appliedAt: number;
  duration: number;
  count: number;
  expiresAt?: number;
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
 * Block Manager
 * Handles user blocking, penalty application, and duration management
 */
export class BlockManager {
  private redis: any | null;
  private redisAvailable: boolean;
  private memoryStore: Map<string, any>;

  constructor(redisClient?: any | null, existingMemoryStore?: Map<string, any>) {
    // Accept dependencies via constructor for testability
    this.redis = redisClient || null;
    this.redisAvailable = this.redis !== null;
    this.memoryStore = existingMemoryStore || new Map();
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
   * Clear penalties for a user (admin function)
   */
  async clearPenalties(userId: string): Promise<{ success: boolean; error?: string }> {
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
   * Check if Redis is available
   */
  isRedisAvailable(): boolean {
    return this.redisAvailable;
  }
}
