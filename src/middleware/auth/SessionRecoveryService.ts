/**
 * Session Recovery Service
 * Handles silent session recovery using refresh tokens when sessions are not found in cache.
 * Implements atomic operations and race condition prevention.
 */

import { Request, Response } from "express";
import crypto from "crypto";
import { sessionCache } from "../../modules/auth/services/session/config.js";
import { AuthenticationError } from "../../utils/standardErrors.js";
import logger from "../../config/logger.js";
import { CookieManager, COOKIE_NAMES } from "../../config/cookies.js";
import {
  createSessionCSRFToken,
  createTokenIdentifier,
} from "../../utils/csrfUnified.js";
import { verifyRefreshToken, JWTError } from "../../utils/jwt.js";
import { CACHE_KEYS } from "./types.js";
import { acquireRecoveryLock, releaseRecoveryLock, delay } from "./RecoveryLockManager.js";

/**
 * Configuration for recovery retry logic
 */
const RECOVERY_MAX_RETRIES = 3;
const RECOVERY_RETRY_DELAY = 100; // 100ms

/**
 * Cleanup stale session data on recovery failure
 */
async function cleanupFailedRecovery(userId: string, tokenHash: string, refreshHash?: string): Promise<void> {
  try {
    const cleanupPromises = [
      sessionCache.del(CACHE_KEYS.USER_SESSION(userId)),
      sessionCache.del(CACHE_KEYS.TOKEN_ACTIVE(tokenHash)),
      sessionCache.del(CACHE_KEYS.LAST_ACTIVITY(tokenHash)),
    ];

    // Clean up refresh token mapping if provided
    if (refreshHash) {
      cleanupPromises.push(sessionCache.del(CACHE_KEYS.USER_REFRESH(userId, refreshHash)));
    }

    await Promise.all(cleanupPromises).catch(() => {});

    logger.debug(`[SessionRecovery] Cleanup completed for user ${userId}`);
  } catch (error) {
    logger.warn(`[SessionRecovery] Cleanup failed for user ${userId}:`, error);
  }
}

/**
 * Attempt to recover session using refresh token
 * Called when session is not found in DB
 * Returns new tokenHash if successful, throws AuthenticationError if not
 */
export async function attemptSessionRecovery(
  req: Request,
  res: Response,
  userId: string,
  userRole: string,
  oldTokenHash: string
): Promise<string> {
  const startTime = Date.now();

  logger.info(`[SessionRecovery] Attempting recovery for user ${userId}`, {
    oldTokenHash: oldTokenHash.slice(0, 12),
    ip: req.ip,
    userAgent: req.headers['user-agent'],
    path: req.path,
  });

  // Acquire recovery lock to prevent race conditions
  const lockAcquired = await acquireRecoveryLock(userId);
  if (!lockAcquired) {
    logger.info(`[SessionRecovery] Another recovery in progress for user ${userId}, will retry`);
    throw new AuthenticationError("Recovery in progress");
  }

  try {
    // Step 1: Extract refresh token from cookies
    const refreshTokenCookie = req.cookies?.[COOKIE_NAMES.REFRESH];
    if (!refreshTokenCookie) {
      logger.warn(`[SessionRecovery] No refresh token cookie found for user ${userId}`);
      throw new AuthenticationError("Session invalidated - no refresh token");
    }

    // Step 2: Verify refresh token signature and expiry
    const { payload } = await verifyRefreshToken(refreshTokenCookie);

    // Step 3: Validate user ID matches
    if (payload.userId !== userId) {
      logger.warn(`[SessionRecovery] User ID mismatch - Token: ${payload.userId}, Expected: ${userId}`);
      throw new AuthenticationError("Session invalidated - user mismatch");
    }

    // Step 4: Check if refresh token is blacklisted
    const refreshHash = crypto.createHash("sha256").update(refreshTokenCookie).digest("hex");
    const { TokenBlacklistService } = await import("../../services/tokenBlacklist.service.js");
    const blacklistEntry = await TokenBlacklistService.isBlacklisted(refreshHash);
    if (blacklistEntry) {
      logger.warn(`[SessionRecovery] Refresh token blacklisted for user ${userId}, reason: ${blacklistEntry.reason}`);
      throw new AuthenticationError("Token has been revoked");
    }

    // Step 5: Atomic check-and-delete refresh token (prevents reuse)
    const cacheKey = CACHE_KEYS.USER_REFRESH(userId, refreshHash);
    const atomicDeleted = await sessionCache.del(cacheKey);

    if (!atomicDeleted) {
      logger.warn(`[SessionRecovery] Refresh token already used for user ${userId}`);
      throw new AuthenticationError("Refresh token already used or invalid");
    }

    // Step 6: Get user from database
    const { User } = await import("../../models/index.js");
    let user;
    try {
      user = await User.findOne({
        where: { id: userId, status: "active" },
      });
    } catch (dbError: any) {
      logger.error(`[SessionRecovery] Database error fetching user ${userId}:`, dbError);
      await cleanupFailedRecovery(userId, oldTokenHash, refreshHash);
      throw new AuthenticationError("Session recovery failed - database error");
    }

    if (!user) {
      logger.warn(`[SessionRecovery] User not found or inactive: ${userId}`);
      await cleanupFailedRecovery(userId, oldTokenHash, refreshHash);
      throw new AuthenticationError("Invalid session");
    }

    // Step 7: Validate session exists in DB with this refresh token
    const { Session } = await import("../../models/index.js");
    let activeSessionRecord: any;
    try {
      activeSessionRecord = await Session.findOne({
        where: {
          refresh_token_hash: refreshHash,
          user_id: userId,
          is_active: true,
        },
      });
    } catch (dbError: any) {
      logger.error(`[SessionRecovery] Database error fetching session for user ${userId}:`, dbError);
      await cleanupFailedRecovery(userId, oldTokenHash, refreshHash);
      throw new AuthenticationError("Session recovery failed - database error");
    }

    if (!activeSessionRecord) {
      logger.warn(`[SessionRecovery] Session not found or inactive for user ${userId}`);
      await cleanupFailedRecovery(userId, oldTokenHash, refreshHash);
      throw new AuthenticationError("Session invalidated");
    }

    // Step 8: Validate token version
    const currentVersion = activeSessionRecord.refresh_token_version || 1;
    if (payload.version !== currentVersion) {
      logger.warn(
        `[SessionRecovery] Token version mismatch for user ${userId}. Token: ${payload.version}, Session: ${currentVersion}`
      );
      throw new AuthenticationError("Token version mismatch");
    }

    // Step 9: Check session hasn't expired
    const now = new Date();
    const expiresAt = activeSessionRecord.expires_at ? new Date(activeSessionRecord.expires_at) : null;
    if (expiresAt && expiresAt.getTime() <= now.getTime()) {
      await Session.update({ is_active: false }, { where: { id: activeSessionRecord.id } });
      logger.warn(`[SessionRecovery] Session expired for user ${userId}`);
      throw new AuthenticationError("Session expired");
    }

    // Step 10: Generate new tokens with incremented version
    const newVersion = currentVersion + 1;
    const { generateAccessToken, generateRefreshToken } = await import("../../utils/jwt.js");
    const accessToken = await generateAccessToken({
      id: user.id,
      username: user.username,
      role: user.role,
    });
    const rotatedRefreshToken = await generateRefreshToken({
      id: user.id,
      role: user.role,
      refreshTokenVersion: newVersion,
    });

    const newAccessHash = crypto.createHash("sha256").update(accessToken.token).digest("hex");
    const newRefreshHash = crypto.createHash("sha256").update(rotatedRefreshToken.token).digest("hex");

    // Step 11: Update session in DB with new tokens
    try {
      await Session.update(
        {
          token_hash: newAccessHash,
          refresh_token_hash: newRefreshHash,
          refresh_token_version: newVersion,
          last_activity: new Date(),
        },
        { where: { id: activeSessionRecord.id } }
      );
    } catch (dbError: any) {
      logger.error(`[SessionRecovery] Database error updating session for user ${userId}:`, dbError);
      await cleanupFailedRecovery(userId, oldTokenHash, refreshHash);
      throw new AuthenticationError("Session recovery failed - database error");
    }

    // Step 12: Update cache mappings with new tokens
    const { getSessionConfig } = await import("../../config/sessionConfig.js");
    const roleConfig = getSessionConfig(userRole);

    try {
      await Promise.all([
        sessionCache.set(CACHE_KEYS.USER_SESSION(userId), newAccessHash, roleConfig.accessTokenTTL),
        sessionCache.set(CACHE_KEYS.USER_REFRESH(userId, newRefreshHash), userId, roleConfig.refreshTokenTTL),
        sessionCache.set(CACHE_KEYS.TOKEN_ACTIVE(newAccessHash), userId, roleConfig.accessTokenTTL),
        sessionCache.set(CACHE_KEYS.LAST_ACTIVITY(newAccessHash), Date.now(), roleConfig.inactivityTimeout + 60),
      ]);
    } catch (cacheError: any) {
      logger.error(`[SessionRecovery] Cache error for user ${userId}:`, cacheError);
    }

    // Step 13: Set new cookies on response
    CookieManager.setAuthCookies(res, accessToken.token, rotatedRefreshToken.token);

    // Step 14: Generate new CSRF token
    const csrfIdentifier = createTokenIdentifier(newAccessHash);
    const csrfToken = await createSessionCSRFToken(csrfIdentifier);
    CookieManager.setCSRFToken(res, csrfToken);

    const duration = Date.now() - startTime;
    logger.info(`[SessionRecovery] ✅ Success for user ${userId}`, {
      oldTokenHash: oldTokenHash.slice(0, 12),
      newTokenHash: newAccessHash.slice(0, 12),
      version: newVersion,
      duration: `${duration}ms`,
    });

    return newAccessHash;
  } catch (error: any) {
    const duration = Date.now() - startTime;

    if (error instanceof AuthenticationError || error instanceof JWTError) {
      logger.warn(`[SessionRecovery] Failed for user ${userId}: ${error.message}`, {
        oldTokenHash: oldTokenHash.slice(0, 12),
        duration: `${duration}ms`,
        errorType: error.constructor.name,
      });
      throw error;
    }

    logger.error(`[SessionRecovery] Unexpected error for user ${userId}:`, {
      error: error.message,
      stack: error.stack,
      oldTokenHash: oldTokenHash.slice(0, 12),
      duration: `${duration}ms`,
    });
    throw new AuthenticationError("Session recovery failed");
  } finally {
    // Always release lock, even on error
    await releaseRecoveryLock(userId);
  }
}

/**
 * Retry wrapper for session recovery with backoff
 */
export async function retrySessionRecovery(
  req: Request,
  res: Response,
  userId: string,
  userRole: string,
  oldTokenHash: string
): Promise<string> {
  let lastError: any = null;

  for (let attempt = 1; attempt <= RECOVERY_MAX_RETRIES; attempt++) {
    try {
      logger.info(`[SessionManager] Attempting session recovery for user ${userId} (attempt ${attempt}/${RECOVERY_MAX_RETRIES})`);

      const newTokenHash = await attemptSessionRecovery(req, res, userId, userRole, oldTokenHash);

      logger.info(`[SessionManager] ✅ Session recovered successfully for user ${userId}`);

      return newTokenHash;
    } catch (recoveryError: any) {
      lastError = recoveryError;

      // If another recovery is in progress, wait and retry
      if (recoveryError.message === "Recovery in progress" && attempt < RECOVERY_MAX_RETRIES) {
        logger.info(`[SessionManager] Recovery in progress for user ${userId}, waiting ${RECOVERY_RETRY_DELAY}ms before retry ${attempt + 1}`);
        await delay(RECOVERY_RETRY_DELAY);

        // Check if session was recovered by another request
        const sessionNow = await sessionCache.get(CACHE_KEYS.USER_SESSION(userId));
        if (sessionNow && sessionNow !== oldTokenHash) {
          logger.info(`[SessionManager] Session recovered by another request for user ${userId}, re-validating`);
          continue;
        }
        continue; // Retry recovery
      }

      logger.warn(`[SessionManager] Session recovery failed for user ${userId} after ${attempt} attempt(s): ${recoveryError.message}`);
      break;
    }
  }

  throw lastError || new AuthenticationError("Session recovery failed");
}
