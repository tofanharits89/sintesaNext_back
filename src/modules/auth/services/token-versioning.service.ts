/**
 * Token Versioning Service
 * 
 * Implements token versioning to prevent race conditions during token refresh
 * and to enable immediate invalidation of all tokens for a user.
 */

import { Redis } from "ioredis";
import logger from '../../../config/logger.js';

interface TokenVersion {
  userId: string;
  version: number;
  createdAt: number;
  reason?: string;
}

export class TokenVersioningService {
  private redis: Redis;
  private readonly VERSION_KEY_PREFIX = "token:version:";
  private readonly VERSION_TTL = 86400 * 7; // 7 days

  constructor(redis: Redis) {
    this.redis = redis;
  }

  /**
   * Get current token version for a user
   */
  async getCurrentVersion(userId: string): Promise<number> {
    try {
      const key = `${this.VERSION_KEY_PREFIX}${userId}`;
      const version = await this.redis.get(key);
      
      if (!version) {
        // Initialize version to 1 if not exists
        await this.redis.setex(key, this.VERSION_TTL, '1');
        return 1;
      }

      return parseInt(version, 10);
    } catch (error: any) {
      logger.error(`[TokenVersioning] Error getting version for user ${userId}:`, error.message);
      return 1; // Default to version 1 on error
    }
  }

  /**
   * Increment token version (invalidates all existing tokens)
   */
  async incrementVersion(userId: string, reason?: string): Promise<number> {
    try {
      const key = `${this.VERSION_KEY_PREFIX}${userId}`;
      const newVersion = await this.redis.incr(key);
      
      // Reset TTL after increment
      await this.redis.expire(key, this.VERSION_TTL);

      logger.info(`[TokenVersioning] Version incremented for user ${userId}`, {
        newVersion,
        reason: reason || 'unspecified',
      });

      // Store version history for audit
      await this.storeVersionHistory(userId, newVersion, reason);

      return newVersion;
    } catch (error: any) {
      logger.error(`[TokenVersioning] Error incrementing version for user ${userId}:`, error.message);
      throw error;
    }
  }

  /**
   * Validate token version
   */
  async validateVersion(userId: string, tokenVersion: number): Promise<boolean> {
    try {
      const currentVersion = await this.getCurrentVersion(userId);
      const isValid = tokenVersion === currentVersion;

      if (!isValid) {
        logger.warn(`[TokenVersioning] Invalid token version for user ${userId}`, {
          tokenVersion,
          currentVersion,
        });
      }

      return isValid;
    } catch (error: any) {
      logger.error(`[TokenVersioning] Error validating version for user ${userId}:`, error.message);
      return false;
    }
  }

  /**
   * Set specific version (use with caution)
   */
  async setVersion(userId: string, version: number, reason?: string): Promise<void> {
    try {
      const key = `${this.VERSION_KEY_PREFIX}${userId}`;
      await this.redis.setex(key, this.VERSION_TTL, version.toString());

      logger.info(`[TokenVersioning] Version set for user ${userId}`, {
        version,
        reason: reason || 'unspecified',
      });

      await this.storeVersionHistory(userId, version, reason);
    } catch (error: any) {
      logger.error(`[TokenVersioning] Error setting version for user ${userId}:`, error.message);
      throw error;
    }
  }

  /**
   * Reset version to 1 (use when user logs in for first time or after long period)
   */
  async resetVersion(userId: string, reason?: string): Promise<void> {
    await this.setVersion(userId, 1, reason || 'version_reset');
  }

  /**
   * Delete version (cleanup)
   */
  async deleteVersion(userId: string): Promise<void> {
    try {
      const key = `${this.VERSION_KEY_PREFIX}${userId}`;
      await this.redis.del(key);
      
      logger.debug(`[TokenVersioning] Version deleted for user ${userId}`);
    } catch (error: any) {
      logger.error(`[TokenVersioning] Error deleting version for user ${userId}:`, error.message);
    }
  }

  /**
   * Store version history for audit trail
   */
  private async storeVersionHistory(userId: string, version: number, reason?: string): Promise<void> {
    try {
      const historyKey = `token:version:history:${userId}`;
      const entry = JSON.stringify({
        version,
        timestamp: Date.now(),
        reason: reason || 'unspecified',
      });

      // Store last 10 version changes
      await this.redis.lpush(historyKey, entry);
      await this.redis.ltrim(historyKey, 0, 9);
      await this.redis.expire(historyKey, this.VERSION_TTL);
    } catch (error: any) {
      logger.warn(`[TokenVersioning] Failed to store version history:`, error.message);
      // Don't throw - history is non-critical
    }
  }

  /**
   * Get version history for a user
   */
  async getVersionHistory(userId: string): Promise<TokenVersion[]> {
    try {
      const historyKey = `token:version:history:${userId}`;
      const entries = await this.redis.lrange(historyKey, 0, -1);

      return entries.map(entry => {
        const parsed = JSON.parse(entry);
        return {
          userId,
          version: parsed.version,
          createdAt: parsed.timestamp,
          reason: parsed.reason,
        };
      });
    } catch (error: any) {
      logger.error(`[TokenVersioning] Error getting version history for user ${userId}:`, error.message);
      return [];
    }
  }

  /**
   * Bulk increment versions for multiple users
   */
  async bulkIncrementVersions(userIds: string[], reason?: string): Promise<Map<string, number>> {
    const results = new Map<string, number>();

    await Promise.all(
      userIds.map(async (userId) => {
        try {
          const newVersion = await this.incrementVersion(userId, reason);
          results.set(userId, newVersion);
        } catch (error: any) {
          logger.error(`[TokenVersioning] Failed to increment version for user ${userId}:`, error.message);
          results.set(userId, -1); // Indicate failure
        }
      })
    );

    return results;
  }

  /**
   * Get statistics
   */
  async getStats(): Promise<{
    totalVersionedUsers: number;
    averageVersion: number;
  }> {
    try {
      const pattern = `${this.VERSION_KEY_PREFIX}*`;
      const keys = await this.redis.keys(pattern);
      
      if (keys.length === 0) {
        return { totalVersionedUsers: 0, averageVersion: 0 };
      }

      const versions = await Promise.all(
        keys.map(async (key) => {
          const version = await this.redis.get(key);
          return version ? parseInt(version, 10) : 0;
        })
      );

      const sum = versions.reduce((acc, v) => acc + v, 0);
      const average = sum / versions.length;

      return {
        totalVersionedUsers: keys.length,
        averageVersion: Math.round(average * 100) / 100,
      };
    } catch (error: any) {
      logger.error(`[TokenVersioning] Error getting stats:`, error.message);
      return { totalVersionedUsers: 0, averageVersion: 0 };
    }
  }
}

// Singleton instance
let versioningServiceInstance: TokenVersioningService | null = null;

/**
 * Initialize the token versioning service
 */
export function initTokenVersioningService(redis: Redis): TokenVersioningService {
  if (!versioningServiceInstance) {
    versioningServiceInstance = new TokenVersioningService(redis);
    logger.info("[TokenVersioning] Service initialized");
  }
  return versioningServiceInstance;
}

/**
 * Get the token versioning service instance
 */
export function getTokenVersioningService(): TokenVersioningService {
  if (!versioningServiceInstance) {
    throw new Error("TokenVersioningService not initialized. Call initTokenVersioningService first.");
  }
  return versioningServiceInstance;
}

export default TokenVersioningService;
