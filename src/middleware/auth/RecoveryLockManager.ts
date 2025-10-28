/**
 * Recovery Lock Manager
 * Handles acquisition and release of recovery locks to prevent race conditions
 * during concurrent session recovery attempts.
 */

import { sessionCache } from "../../modules/auth/services/session/config.js";
import logger from "../../config/logger.js";
import { CACHE_KEYS } from "./types.js";

/**
 * Recovery lock configuration
 */
const RECOVERY_LOCK_TTL = 5; // 5 seconds

/**
 * Acquire recovery lock to prevent race conditions
 * Returns true if lock acquired, false if another recovery is in progress
 */
export async function acquireRecoveryLock(userId: string): Promise<boolean> {
  const lockKey = CACHE_KEYS.RECOVERY_LOCK(userId);
  try {
    // Check if lock already exists
    const exists = await sessionCache.has(lockKey);
    if (exists) {
      return false; // Lock already held
    }

    // Set lock with TTL
    await sessionCache.set(lockKey, '1', RECOVERY_LOCK_TTL);
    return true;
  } catch (error) {
    logger.warn(`[SessionRecovery] Failed to acquire lock for user ${userId}:`, error);
    return false;
  }
}

/**
 * Release recovery lock
 */
export async function releaseRecoveryLock(userId: string): Promise<void> {
  const lockKey = CACHE_KEYS.RECOVERY_LOCK(userId);
  try {
    await sessionCache.del(lockKey);
  } catch (error) {
    logger.warn(`[SessionRecovery] Failed to release lock for user ${userId}:`, error);
  }
}

/**
 * Wait for a short period before retrying
 */
export function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
