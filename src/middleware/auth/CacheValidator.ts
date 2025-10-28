/**
 * Cache Validation Module
 * Handles cache fallback logic, validation, and cleanup
 */

import { sessionCache } from "../../modules/auth/services/session/config.js";
import { AuthenticationError } from "../../utils/standardErrors.js";
import logger from "../../config/logger.js";
import { config } from "../../config/index.js";

/**
 * Validate cache operation with fallback
 */
export async function validateCacheOperation<T>(
  cacheKey: string,
  cacheOperation: () => Promise<T>,
  fallbackOperation: () => Promise<T>,
  operationName: string
): Promise<T> {
  try {
    // Try cache first
    const result = await cacheOperation();

    // Validate result if needed
    if (result !== null && result !== undefined) {
      if (config.app.env === "development") {
        logger.debug(`[CacheValidator] Cache hit for ${operationName}: ${cacheKey}`);
      }
      return result;
    }

    // Cache miss or invalid - try fallback
    logger.info(`[CacheValidator] Cache miss for ${operationName}: ${cacheKey}`);
    return await fallbackOperation();
  } catch (error) {
    // Cache error - graceful fallback to database
    logger.warn(
      `[CacheValidator] Cache error for ${operationName}: ${cacheKey}. Falling back to database.`,
      error
    );

    try {
      return await fallbackOperation();
    } catch (fallbackError) {
      logger.error(
        `[CacheValidator] Fallback failed for ${operationName}: ${cacheKey}`,
        fallbackError
      );
      throw new AuthenticationError(`${operationName} failed`);
    }
  }
}

/**
 * Verify cache consistency between multiple keys
 */
export async function verifyCacheConsistency(
  userId: string,
  tokenHash: string,
  expectedTokenHash?: string
): Promise<{ isValid: boolean; issues: string[] }> {
  const issues: string[] = [];

  try {
    const [currentSessionHash, activeUserId] = await Promise.all([
      sessionCache.get(`user_session:${userId}`),
      sessionCache.get(`token_active:${tokenHash}`)
    ]);

    // Check if token is active for this user
    if (activeUserId !== String(userId)) {
      issues.push(`Token not active for user ${userId}`);
    }

    // Check if session hash matches (if expected hash provided)
    if (expectedTokenHash && currentSessionHash !== expectedTokenHash) {
      issues.push(`Session hash mismatch: expected ${expectedTokenHash}, got ${currentSessionHash}`);
    }

    // If we have a current session hash, validate it's associated with correct user
    if (currentSessionHash && activeUserId !== String(userId)) {
      issues.push(`Session hash exists but not associated with user ${userId}`);
    }

    const isValid = issues.length === 0;

    if (!isValid && config.app.env === "development") {
      logger.debug(`[CacheValidator] Cache consistency check failed for user ${userId}:`, {
        issues,
        currentSessionHash: currentSessionHash?.slice(0, 12) + "...",
        activeUserId,
        expectedTokenHash: expectedTokenHash?.slice(0, 12) + "...",
      });
    }

    return { isValid, issues };
  } catch (error) {
    logger.warn(`[CacheValidator] Cache consistency check error for user ${userId}:`, error);
    return {
      isValid: false,
      issues: [`Cache consistency check failed: ${(error as Error).message}`]
    };
  }
}

/**
 * Clean up all cache entries for a session
 */
export async function cleanupSessionCache(
  userId: string,
  tokenHash: string
): Promise<void> {
  try {
    // Only delete the user_session mapping if it currently points to this token
    try {
      const current = await sessionCache.get(`user_session:${userId}`);
      if (typeof current === 'string' && current === tokenHash) {
        await sessionCache.del(`user_session:${userId}`);
      }
    } catch {}

    // Always clear token-indexed mappings for this token
    await Promise.all([
      sessionCache.del(`token_active:${tokenHash}`).catch(() => {}),
      sessionCache.del(`last_activity:${tokenHash}`).catch(() => {}),
    ]);

    // Clear all refresh keys for this user (new pattern: user_refresh:userId:refreshHash)
    try {
      const { cache } = await import("../../services/cache.js");
      await cache.clearPattern(`session:user_refresh:${userId}:*`);
    } catch {}

    logger.debug(`[CacheValidator] Cleaned up session cache for user ${userId}`);
  } catch (error) {
    logger.warn(`[CacheValidator] Cache cleanup error for user ${userId}:`, error);
    // Don't throw - cleanup should not block the operation
  }
}

/**
 * Prefill cache for a validated session
 */
export async function prefillSessionCache(
  userId: string,
  userRole: string,
  tokenHash: string,
  lastActivityMs: number
): Promise<void> {
  try {
    const { getSessionConfig } = await import("../../config/sessionConfig.js");
    const roleConfig = getSessionConfig(userRole);

    await Promise.all([
      sessionCache.set(`user_session:${userId}`, tokenHash, roleConfig.accessTokenTTL),
      sessionCache.set(`token_active:${tokenHash}`, String(userId), roleConfig.accessTokenTTL),
      sessionCache.set(`last_activity:${tokenHash}`, lastActivityMs, roleConfig.inactivityTimeout + 60),
    ]);

    if (config.app.env === "development") {
      logger.debug(
        `[CacheValidator] Prefilled session cache for user ${userId}`,
        {
          tokenHash: tokenHash.slice(0, 12) + "...",
          accessTokenTTL: roleConfig.accessTokenTTL,
          inactivityTimeout: roleConfig.inactivityTimeout,
        }
      );
    }
  } catch (error) {
    logger.warn(`[CacheValidator] Cache prefill error for user ${userId}:`, error);
    // Don't throw - cache prefill is optimization, not critical
  }
}

/**
 * Check if cache is healthy
 */
export async function isCacheHealthy(): Promise<boolean> {
  try {
    const testKey = `health_check:${Date.now()}`;
    await sessionCache.set(testKey, "ok", 10);
    const result = await sessionCache.get(testKey);
    await sessionCache.del(testKey);

    const isHealthy = result === "ok";

    if (!isHealthy) {
      logger.warn("[CacheValidator] Cache health check failed: unexpected result");
    }

    return isHealthy;
  } catch (error) {
    logger.error("[CacheValidator] Cache health check failed:", error);
    return false;
  }
}

/**
 * Get cache statistics for monitoring
 */
export async function getCacheStats(): Promise<{
  healthy: boolean;
  sessionKeys: number;
  lastActivityKeys: number;
}> {
  try {
    const healthy = await isCacheHealthy();

    // Note: Redis INFO command would be needed for detailed stats
    // This is a simplified version
    return {
      healthy,
      sessionKeys: 0, // Would need Redis SCAN to count
      lastActivityKeys: 0, // Would need Redis SCAN to count
    };
  } catch (error) {
    logger.warn("[CacheValidator] Failed to get cache stats:", error);
    return {
      healthy: false,
      sessionKeys: 0,
      lastActivityKeys: 0,
    };
  }
}
