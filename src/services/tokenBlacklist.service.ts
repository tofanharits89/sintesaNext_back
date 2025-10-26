/**
 * Token Blacklist Service
 *
 * Provides immediate token revocation capabilities for security incidents,
 * password changes, and logout-from-all-devices functionality.
 */

import { cache } from "./cache.js";

export interface BlacklistEntry {
  reason: string;
  userId: string;
  tokenType: "access" | "refresh";
  blacklistedAt: Date;
  expiresAt: Date;
}

export class TokenBlacklistService {
  private static readonly PREFIX = "blacklist";

  /**
   * Blacklist a token hash
   * @param tokenHash - SHA256 hash of the token
   * @param ttlSeconds - Time to live in seconds (defaults to token expiry)
   * @param reason - Reason for blacklisting
   * @param userId - User ID associated with the token
   * @param tokenType - Type of token (access or refresh)
   */
  static async blacklistToken(
    tokenHash: string,
    ttlSeconds: number,
    reason: string,
    userId: string,
    tokenType: "access" | "refresh" = "access",
  ): Promise<void> {
    const key = this.getBlacklistKey(tokenHash);
    const entry: BlacklistEntry = {
      reason,
      userId,
      tokenType,
      blacklistedAt: new Date(),
      expiresAt: new Date(Date.now() + ttlSeconds * 1000),
    };

    await cache.set(key, entry, { ttl: ttlSeconds });
  }

  /**
   * Check if a token is blacklisted
   * @param tokenHash - SHA256 hash of the token
   * @returns Blacklist entry if blacklisted, null otherwise
   */
  static async isBlacklisted(tokenHash: string): Promise<BlacklistEntry | null> {
    const key = this.getBlacklistKey(tokenHash);
    const entry = await cache.get(key);

    return entry || null;
  }

  /**
   * Blacklist all tokens for a specific user
   * @param userId - User ID
   * @param ttlSeconds - Time to live in seconds
   * @param reason - Reason for blacklisting
   */
  static async blacklistUserTokens(
    userId: string,
    ttlSeconds: number,
    reason: string = "User logout all devices",
  ): Promise<void> {
    // Get all session tokens for the user
    const sessionKeys = await cache.keys(`session:user_session:${userId}:*`);

    if (sessionKeys.length === 0) {
      return;
    }

    // Process in batches to avoid overwhelming Redis
    const batchSize = 50;
    for (let i = 0; i < sessionKeys.length; i += batchSize) {
      const batch = sessionKeys.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (key: string) => {
          // Extract token hash from key
          const parts = key.split(":");
          const tokenHash = parts[parts.length - 1];

          if (tokenHash && tokenHash.length === 64) {
            await this.blacklistToken(
              tokenHash,
              ttlSeconds,
              reason,
              userId,
              "refresh",
            );
          }
        }),
      );
    }
  }

  /**
   * Blacklist refresh tokens by pattern
   * @param userId - User ID
   * @param pattern - Pattern to match (e.g., "user_refresh:123:*")
   * @param ttlSeconds - Time to live in seconds
   * @param reason - Reason for blacklisting
   */
  static async blacklistByPattern(
    userId: string,
    pattern: string,
    ttlSeconds: number,
    reason: string = "Security incident",
  ): Promise<number> {
    // Clear the pattern from cache (invalidates tokens)
    const deletedCount = await cache.clearPattern(pattern);

    // Also blacklist any specific hashes we can find
    const keys = await cache.keys(pattern);
    let blacklistedCount = 0;

    for (const key of keys) {
      // Extract hash from key
      const parts = key.split(":");
      const hash = parts[parts.length - 1];

      if (hash && hash.length === 64) {
        await this.blacklistToken(hash, ttlSeconds, reason, userId, "refresh");
        blacklistedCount++;
      }
    }

    return blacklistedCount || deletedCount;
  }

  /**
   * Get blacklist statistics
   * @returns Statistics about blacklisted tokens
   */
  static async getBlacklistStats(): Promise<{
    totalBlacklisted: number;
    byType: { access: number; refresh: number };
    expired: number;
  }> {
    const keys = await cache.keys(`${this.PREFIX}:*`);
    let accessCount = 0;
    let refreshCount = 0;
    let expiredCount = 0;

    const now = Date.now();

    for (const key of keys) {
      const entry = await cache.get(key);
      if (!entry) continue;

      if (entry.tokenType === "access") {
        accessCount++;
      } else {
        refreshCount++;
      }

      if (entry.expiresAt && new Date(entry.expiresAt).getTime() < now) {
        expiredCount++;
      }
    }

    return {
      totalBlacklisted: keys.length,
      byType: { access: accessCount, refresh: refreshCount },
      expired: expiredCount,
    };
  }

  /**
   * Clean up expired blacklist entries
   * @returns Number of entries cleaned
   */
  static async cleanupExpired(): Promise<number> {
    const keys = await cache.keys(`${this.PREFIX}:*`);
    let cleanedCount = 0;
    const now = Date.now();

    for (const key of keys) {
      const entry = await cache.get(key);
      if (!entry) {
        // Entry doesn't exist or expired, delete it
        await cache.del(key);
        cleanedCount++;
        continue;
      }

      if (entry.expiresAt && new Date(entry.expiresAt).getTime() < now) {
        await cache.del(key);
        cleanedCount++;
      }
    }

    return cleanedCount;
  }

  /**
   * Remove a token from blacklist (unblacklist)
   * @param tokenHash - SHA256 hash of the token
   */
  static async unblacklistToken(tokenHash: string): Promise<boolean> {
    const key = this.getBlacklistKey(tokenHash);
    return await cache.del(key);
  }

  /**
   * Get blacklist key
   * @private
   */
  private static getBlacklistKey(tokenHash: string): string {
    return `${this.PREFIX}:${tokenHash}`;
  }
}

export default TokenBlacklistService;
