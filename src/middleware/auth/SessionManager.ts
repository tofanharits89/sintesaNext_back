/**
 * Session Management Module
 * Handles session validation, cache management, and activity tracking
 * 
 * PHASE 1: Silent Session Recovery
 * When a session is not found in DB, attempts to recover using refresh token
 * before forcing logout. Maintains single-session architecture with graceful recovery.
 * 
 * PHASE 3: Edge Case Handling
 * - Race condition prevention with recovery locks
 * - Graceful error handling with specific error types
 * - Retry logic for concurrent recovery attempts
 * - Proper cleanup on failures
 */

import { Request, Response, NextFunction } from "express";
import { Op } from "sequelize";
import crypto from "crypto";
import { sessionCache } from "../../modules/auth/services/session/config.js";
import { AuthenticationError } from "../../utils/standardErrors.js";
import logger from "../../config/logger.js";
import { config } from "../../config/index.js";
import { verifyRefreshToken, JWTError } from "../../utils/jwt.js";
import { CookieManager, COOKIE_NAMES } from "../../config/cookies.js";
import {
  createSessionCSRFToken,
  createTokenIdentifier,
} from "../../utils/csrfUnified.js";

/**
 * PHASE 3: Recovery lock configuration
 */
const RECOVERY_LOCK_TTL = 5; // 5 seconds
const RECOVERY_RETRY_DELAY = 100; // 100ms
const RECOVERY_MAX_RETRIES = 3;

/**
 * Acquire recovery lock to prevent race conditions
 * Returns true if lock acquired, false if another recovery is in progress
 */
async function acquireRecoveryLock(userId: string): Promise<boolean> {
  const lockKey = `recovery_lock:${userId}`;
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
async function releaseRecoveryLock(userId: string): Promise<void> {
  const lockKey = `recovery_lock:${userId}`;
  try {
    await sessionCache.del(lockKey);
  } catch (error) {
    logger.warn(`[SessionRecovery] Failed to release lock for user ${userId}:`, error);
  }
}

/**
 * Wait for a short period before retrying
 */
function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * PHASE 3: Cleanup stale session data on recovery failure
 * Ensures no orphaned cache entries or partial session state
 */
async function cleanupFailedRecovery(userId: string, tokenHash: string, refreshHash?: string): Promise<void> {
  try {
    const cleanupPromises = [
      sessionCache.del(`user_session:${userId}`),
      sessionCache.del(`token_active:${tokenHash}`),
      sessionCache.del(`last_activity:${tokenHash}`),
    ];
    
    // Clean up refresh token mapping if provided
    if (refreshHash) {
      cleanupPromises.push(sessionCache.del(`user_refresh:${userId}:${refreshHash}`));
    }
    
    await Promise.all(cleanupPromises).catch(() => {});
    
    logger.debug(`[SessionRecovery] Cleanup completed for user ${userId}`);
  } catch (error) {
    logger.warn(`[SessionRecovery] Cleanup failed for user ${userId}:`, error);
    // Don't throw - cleanup failure shouldn't block the error flow
  }
}

/**
 * Attempt to recover session using refresh token
 * Called when session is not found in DB
 * Returns new tokenHash if successful, throws AuthenticationError if not
 * 
 * Security features:
 * - Atomic refresh token validation (prevents reuse)
 * - Token version validation (prevents stale tokens)
 * - Blacklist checking (prevents revoked tokens)
 * - User status validation (prevents deactivated accounts)
 */
async function attemptSessionRecovery(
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

  // PHASE 3: Acquire recovery lock to prevent race conditions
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

    // Wrap recovery logic in try-catch for proper cleanup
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
    const cacheKey = `user_refresh:${userId}:${refreshHash}`;
    const atomicDeleted = await sessionCache.del(cacheKey);

    if (!atomicDeleted) {
      logger.warn(`[SessionRecovery] Refresh token already used for user ${userId}`);
      throw new AuthenticationError("Refresh token already used or invalid");
    }

    // Step 6: Get user from database (PHASE 3: with error handling)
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

    // Step 7: Validate session exists in DB with this refresh token (PHASE 3: with error handling)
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

    // Step 11: Update session in DB with new tokens (PHASE 3: with error handling)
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

    // Step 12: Update cache mappings with new tokens (PHASE 3: with error handling)
    const { getSessionConfig } = await import("../../config/sessionConfig.js");
    const roleConfig = getSessionConfig(userRole);

    try {
      await Promise.all([
        sessionCache.set(`user_session:${userId}`, newAccessHash, roleConfig.accessTokenTTL),
        sessionCache.set(`user_refresh:${userId}:${newRefreshHash}`, userId, roleConfig.refreshTokenTTL),
        sessionCache.set(`token_active:${newAccessHash}`, userId, roleConfig.accessTokenTTL),
        sessionCache.set(`last_activity:${newAccessHash}`, Date.now(), roleConfig.inactivityTimeout + 60),
      ]);
    } catch (cacheError: any) {
      logger.error(`[SessionRecovery] Cache error for user ${userId}:`, cacheError);
      // Cache failure is not fatal - session is in DB, cookies will be set
      // Log but continue with recovery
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
    
    // PHASE 3: Enhanced error handling with specific error types
    if (error instanceof AuthenticationError || error instanceof JWTError) {
      logger.warn(`[SessionRecovery] Failed for user ${userId}: ${error.message}`, {
        oldTokenHash: oldTokenHash.slice(0, 12),
        duration: `${duration}ms`,
        errorType: error.constructor.name,
      });
      throw error;
    }
    
    // PHASE 3: Graceful handling of unexpected errors (DB down, network issues)
    logger.error(`[SessionRecovery] Unexpected error for user ${userId}:`, {
      error: error.message,
      stack: error.stack,
      oldTokenHash: oldTokenHash.slice(0, 12),
      duration: `${duration}ms`,
    });
    throw new AuthenticationError("Session recovery failed");
  } finally {
    // PHASE 3: Always release lock, even on error
    await releaseRecoveryLock(userId);
  }
}

/**
 * Validate session mappings using centralized cache configuration
 * 
 * @param userId - User ID to validate
 * @param userRole - User role for session config
 * @param tokenHash - Token hash to validate
 * @param path - Request path for logging
 * @param recoveryContext - Optional context for session recovery (req, res)
 */
export async function validateSessionMappings(
  userId: string,
  userRole: string,
  tokenHash: string,
  path: string,
  recoveryContext?: { req: Request; res: Response }
): Promise<void> {
  try {
    // Check if token is blacklisted FIRST
    const { TokenBlacklistService } = await import("../../services/tokenBlacklist.service.js");
    const blacklistEntry = await TokenBlacklistService.isBlacklisted(tokenHash);
    if (blacklistEntry) {
      logger.info(`[SessionManager] Token blacklisted for user ${userId}, reason: ${blacklistEntry.reason}`);
      // Clear cache mappings
      await Promise.all([
        sessionCache.del(`user_session:${userId}`),
        sessionCache.del(`token_active:${tokenHash}`),
      ]).catch(() => {});
      throw new AuthenticationError("Session invalidated");
    }

    const [currentSessionHash, activeUserId] = await Promise.all([
      sessionCache.get(`user_session:${userId}`),
      sessionCache.get(`token_active:${tokenHash}`)
    ]);

    logger.info(`[SessionManager.validateMappings] Cache check - user_session:${userId} = ${currentSessionHash?.slice(0, 12) ?? 'null'}...`);
    logger.info(`[SessionManager.validateMappings] Cache check - token_active:${tokenHash.slice(0, 12)}... = ${activeUserId}`);

    // Debug logging with reduced verbosity in production
    if (config.app.env === "development") {
      const debugTokenSlice = tokenHash.slice(0, 12);
      const debugCurrentSlice = currentSessionHash ? currentSessionHash.slice(0, 12) : 'null';
      logger.debug(`[SessionManager] userId=${userId}, path=${path}, userSessionHash=${debugCurrentSlice}..., tokenActive=${activeUserId}, tokenHash=${debugTokenSlice}...`);
    }

    // Fast-path: both mappings are present and consistent
    if (activeUserId === String(userId) && currentSessionHash === tokenHash) {
      logger.info(`[SessionManager.validateMappings] ✅ Fast-path: Cache mappings consistent, validation passed`);
      return;
    }

    logger.info(`[SessionManager.validateMappings] ⚠️ Cache miss/mismatch - activeUserId match: ${activeUserId === String(userId)}, currentSessionHash match: ${currentSessionHash === tokenHash}`);

    // Cache miss or mismatch → graceful DB fallback to avoid false logouts
    logger.info(
      `[SessionManager] Cache miss/mismatch for user ${userId} (path=${path}). Falling back to DB validation.`
    );

    const now = new Date();
    const { Session } = await import("../../models/index.js");
    const dbSession: any = await Session.findOne({
      where: { token_hash: tokenHash, user_id: userId, is_active: true, expires_at: { [Op.gt]: now } },
      attributes: ["id", "last_activity", "expires_at"],
    });

    logger.info(`[SessionManager.validateMappings] DB query result - Session found: ${!!dbSession}, ID: ${dbSession?.id}, LastActivity: ${dbSession?.last_activity}`);

    if (!dbSession) {
      logger.warn(`[SessionManager.validateMappings] ❌ No active session found in DB`);
      
      // PHASE 1 + PHASE 3: Attempt silent session recovery with retry logic
      if (recoveryContext?.req && recoveryContext?.res) {
        let lastError: any = null;
        
        // PHASE 3: Retry logic for concurrent recovery attempts
        for (let attempt = 1; attempt <= RECOVERY_MAX_RETRIES; attempt++) {
          try {
            logger.info(`[SessionManager] Attempting session recovery for user ${userId} (attempt ${attempt}/${RECOVERY_MAX_RETRIES})`);
            
            const newTokenHash = await attemptSessionRecovery(
              recoveryContext.req,
              recoveryContext.res,
              userId,
              userRole,
              tokenHash
            );
            
            // Recovery successful - update request with new token hash
            (recoveryContext.req as any).tokenHash = newTokenHash;
            
            logger.info(`[SessionManager] ✅ Session recovered successfully for user ${userId}`);
            
            // Continue validation with new session (recursive call with new token)
            // This will hit the fast-path since cache is now populated
            return await validateSessionMappings(userId, userRole, newTokenHash, path, recoveryContext);
            
          } catch (recoveryError: any) {
            lastError = recoveryError;
            
            // PHASE 3: If another recovery is in progress, wait and retry
            if (recoveryError.message === "Recovery in progress" && attempt < RECOVERY_MAX_RETRIES) {
              logger.info(`[SessionManager] Recovery in progress for user ${userId}, waiting ${RECOVERY_RETRY_DELAY}ms before retry ${attempt + 1}`);
              await delay(RECOVERY_RETRY_DELAY);
              
              // Check if session was recovered by another request
              const sessionNow = await sessionCache.get(`user_session:${userId}`);
              if (sessionNow && sessionNow !== tokenHash) {
                logger.info(`[SessionManager] Session recovered by another request for user ${userId}, re-validating`);
                // Another request recovered the session, retry validation with current token
                // This will likely fail but will trigger proper error or succeed if tokens match
                continue;
              }
              continue; // Retry recovery
            }
            
            // PHASE 3: For other errors or max retries reached, fail
            logger.warn(`[SessionManager] Session recovery failed for user ${userId} after ${attempt} attempt(s): ${recoveryError.message}`);
            break;
          }
        }
        
        // All retries exhausted, clear cache and fail
        await Promise.all([
          sessionCache.del(`user_session:${userId}`),
          sessionCache.del(`token_active:${tokenHash}`),
        ]).catch(() => {});
        
        throw new AuthenticationError(lastError?.message || "Session invalidated");
      } else {
        // No recovery context available (called from non-middleware context)
        logger.warn(`[SessionManager] No recovery context available for user ${userId}`);
        
        // Clear stale cache remnants
        await Promise.all([
          sessionCache.del(`user_session:${userId}`),
          sessionCache.del(`token_active:${tokenHash}`),
        ]).catch(() => {});
        
        throw new AuthenticationError("Session invalidated");
      }
    }

    logger.info(`[SessionManager.validateMappings] ✅ DB session found and valid`);

    // Enforce inactivity using Redis-tracked last_activity when available
    const { getSessionConfig } = await import("../../config/sessionConfig.js");
    const roleConfig = getSessionConfig(userRole);

    logger.info(`[SessionManager.validateMappings] Inactivity check - Role: ${userRole}, Timeout: ${roleConfig.inactivityTimeout}s`);

    let lastActivityMs: number | null = null;
    try {
      const redisLast = await sessionCache.get(`last_activity:${tokenHash}`);
      logger.info(`[SessionManager.validateMappings] Redis last_activity: ${redisLast}`);

      if (redisLast !== null && redisLast !== undefined) {
        const parsed = Number(redisLast);
        if (!Number.isNaN(parsed) && parsed > 0) {
          lastActivityMs = parsed;
          logger.info(`[SessionManager.validateMappings] Using Redis last_activity: ${new Date(lastActivityMs).toISOString()}`);
        }
      }
    } catch (e) {
      logger.warn(`[SessionManager.validateMappings] Failed to get Redis last_activity: ${e}`);
    }

    if (!lastActivityMs) {
      logger.info(`[SessionManager.validateMappings] No Redis last_activity, using DB last_activity`);
      const last = dbSession.last_activity ? new Date(dbSession.last_activity).getTime() : 0;
      lastActivityMs = last || 0;
      logger.info(`[SessionManager.validateMappings] DB last_activity: ${dbSession.last_activity}, timestamp: ${lastActivityMs}`);

      // ADD: Check inactivity even when using DB fallback
      const inactiveMs = Date.now() - lastActivityMs;
      logger.info(`[SessionManager.validateMappings] Inactivity check (DB) - Now: ${new Date().toISOString()}, LastActivity: ${new Date(lastActivityMs).toISOString()}, Inactive: ${Math.floor(inactiveMs/1000)}s, Timeout: ${roleConfig.inactivityTimeout}s`);

      if (inactiveMs >= roleConfig.inactivityTimeout * 1000) {
        logger.error(`[SessionManager.validateMappings] ❌ INACTIVITY TIMEOUT - Inactive: ${Math.floor(inactiveMs/1000)}s >= Timeout: ${roleConfig.inactivityTimeout}s`);
        throw new AuthenticationError("Session expired due to inactivity");
      }

      logger.info(`[SessionManager.validateMappings] ✅ Inactivity check passed (from DB)`);
    }

    const inactiveMs = lastActivityMs ? Date.now() - lastActivityMs : Number.POSITIVE_INFINITY;
    logger.info(`[SessionManager.validateMappings] Final inactivity check - Inactive: ${Math.floor(inactiveMs/1000)}s, Timeout: ${roleConfig.inactivityTimeout}s`);

    if (inactiveMs >= roleConfig.inactivityTimeout * 1000) {
      // Mark session inactive and clear caches
      logger.error(`[SessionManager.validateMappings] ❌ INACTIVITY TIMEOUT - Inactive: ${Math.floor(inactiveMs/1000)}s >= Timeout: ${roleConfig.inactivityTimeout}s`);
      logger.info(`[SessionManager] User ${userId} timeout: ${Math.floor(inactiveMs/1000)}s/${roleConfig.inactivityTimeout}s`);

      await Session.update({ is_active: false }, { where: { id: dbSession.id } }).catch(() => {});
      await Promise.all([
        sessionCache.del(`user_session:${userId}`),
        sessionCache.del(`token_active:${tokenHash}`),
        sessionCache.del(`last_activity:${tokenHash}`),
      ]).catch(() => {});
      throw new AuthenticationError("Session expired due to inactivity");
    }

    // Session is valid → restore cache mappings with proper TTL
    await Promise.all([
      sessionCache.set(`user_session:${userId}`, tokenHash, roleConfig.accessTokenTTL),
      sessionCache.set(`token_active:${tokenHash}`, String(userId), roleConfig.accessTokenTTL),
      sessionCache.set(`last_activity:${tokenHash}`, Date.now(), roleConfig.inactivityTimeout + 60), // +1min buffer
    ]);
    logger.info(`[SessionManager] Restored session cache mappings from DB for user ${userId}`);
  } catch (e: any) {
    if (e instanceof AuthenticationError) {
      throw e;
    }
    logger.warn(`Session mapping check failed: ${e.message}, path=${path}`);
    throw new AuthenticationError("Authentication failed");
  }
}

/**
 * Extend active session with sliding window using centralized config
 */
export async function extendActiveSession(
  user: any,
  tokenHash: string
): Promise<void> {
  try {
    const { Session } = await import("../../models/index.js");
    const { getSessionConfig } = await import("../../config/sessionConfig.js");

    const session = await Session.findOne({
      where: { token_hash: tokenHash, is_active: true },
      attributes: ['last_activity', 'created_at'],
    });

    if (session) {
      const roleConfig = getSessionConfig(user.role);
      // Prefer Redis-tracked last_activity to avoid DB write latency races
      let lastActivity: Date;
      try {
        const redisLast = await sessionCache.get(`last_activity:${tokenHash}`);
        if (redisLast !== null && redisLast !== undefined) {
          const parsed = Number(redisLast);
          if (!Number.isNaN(parsed) && parsed > 0) {
            lastActivity = new Date(parsed);
          } else {
            lastActivity = new Date(session.last_activity);
          }
        } else {
          lastActivity = new Date(session.last_activity);
        }
      } catch {
        lastActivity = new Date(session.last_activity);
      }
      const now = new Date();
      const inactiveSeconds = (now.getTime() - lastActivity.getTime()) / 1000;

      // Check if user has exceeded inactivity timeout
      if (inactiveSeconds >= roleConfig.inactivityTimeout) {
        logger.info(`[SessionManager] User ${user.id} exceeded inactivity timeout (${inactiveSeconds}s), logging out`);

        // Deactivate session and clear cache
        await Promise.all([
          Session.update({ is_active: false }, { where: { token_hash: tokenHash } }),
          sessionCache.del(`user_session:${user.id}`),
          sessionCache.del(`token_active:${tokenHash}`),
          sessionCache.del(`last_activity:${tokenHash}`),
        ]);

        // Clear all refresh keys for this user (pattern)
        try {
          const { cache } = await import("../../services/cache.js");
          await cache.clearPattern(`user_refresh:${user.id}:*`);
        } catch {}

        throw new AuthenticationError("Session expired due to inactivity");
      }

      // User is active - extend cache TTL (sliding window)
      await Promise.all([
        sessionCache.set(`user_session:${user.id}`, tokenHash, roleConfig.accessTokenTTL),
        sessionCache.set(`token_active:${tokenHash}`, String(user.id), roleConfig.accessTokenTTL),
        // Track last activity in Redis with inactivity timeout TTL + buffer to enable sliding window
        sessionCache.set(`last_activity:${tokenHash}`, Date.now(), roleConfig.inactivityTimeout + 60), // +1min buffer
      ]);

      // Update last_activity in DB (synchronous for consistency)
      try {
        await Session.update(
          { last_activity: now },
          { where: { token_hash: tokenHash } }
        );
      } catch (err) {
        logger.warn('[SessionManager] Failed to update last_activity:', err);
        // Don't throw - session should continue working
      }

      if (config.app.env === "development") {
        logger.debug(
          `[SessionManager] Extended cache TTL for active user ${user.id} ` +
          `(inactive: ${inactiveSeconds.toFixed(0)}s, threshold: ${roleConfig.inactivityTimeout}s, ` +
          `redis_ttl: ${roleConfig.inactivityTimeout + 60}s)`
        );
      }
    }
  } catch (activityErr: any) {
    if (activityErr instanceof AuthenticationError) {
      throw activityErr;
    }
    // Don't fail request if activity tracking fails
    logger.debug('[SessionManager] Failed to track activity:', activityErr.message);
  }
}

/**
 * Enforce absolute session timeout from database record
 * Minimal read (indexed by token_hash); clears mappings on expiry
 */
export async function enforceAbsoluteTimeout(
  userId: string,
  tokenHash: string
): Promise<void> {
  try {
    const { Session } = await import("../../models/index.js");
    const now = new Date();

    const session: any = await Session.findOne({
      where: { token_hash: tokenHash, user_id: userId, is_active: true },
      attributes: ["id", "expires_at"],
    });

    if (!session) {
      // Stale mappings – clear and invalidate
      await Promise.all([
        sessionCache.del(`user_session:${userId}`),
        sessionCache.del(`token_active:${tokenHash}`),
      ]).catch(() => {});
      try {
        const { cache } = await import("../../services/cache.js");
        await cache.clearPattern(`user_refresh:${userId}:*`);
      } catch {}
      throw new AuthenticationError("Session invalidated");
    }

    const expiresAt = session.expires_at ? new Date(session.expires_at) : null;
    if (expiresAt && expiresAt.getTime() <= now.getTime()) {
      // Deactivate and clear caches
      await Session.update({ is_active: false }, { where: { id: session.id } });
      await Promise.all([
        sessionCache.del(`user_session:${userId}`),
        sessionCache.del(`token_active:${tokenHash}`),
      ]).catch(() => {});
      try {
        const { cache } = await import("../../services/cache.js");
        await cache.clearPattern(`user_refresh:${userId}:*`);
      } catch {}
      throw new AuthenticationError("Session expired due to absolute timeout");
    }
  } catch (err: any) {
    if (err instanceof AuthenticationError) throw err;
    // Fail safe: do not allow potentially over-extended sessions when DB errors
    throw new AuthenticationError("Authentication failed");
  }
}

/**
 * Main session validation middleware
 */
export const SessionManager = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const user = (req as any).user;
    const tokenHash = (req as any).tokenHash;

    logger.info(`[SessionManager] Starting for user: ${user?.id}, path: ${req.path}, tokenHash: ${tokenHash?.slice(0, 12)}...`);

    if (!user || !tokenHash) {
      logger.error(`[SessionManager] ❌ Missing user or tokenHash - User: ${!!user}, TokenHash: ${!!tokenHash}`);
      throw new AuthenticationError("Session validation failed");
    }

    // Validate session mappings (with recovery context for Phase 1)
    logger.info(`[SessionManager] Step 1: Validating session mappings...`);
    await validateSessionMappings(user.id, user.role, tokenHash, req.path, { req, res });
    logger.info(`[SessionManager] ✅ Session mappings valid`);

    // Enforce absolute timeout
    logger.info(`[SessionManager] Step 2: Enforcing absolute timeout...`);
    await enforceAbsoluteTimeout(user.id, tokenHash);
    logger.info(`[SessionManager] ✅ Absolute timeout check passed`);

    // Extend active session with sliding window
    logger.info(`[SessionManager] Step 3: Extending active session...`);
    await extendActiveSession(user, tokenHash);
    logger.info(`[SessionManager] ✅ Session extended successfully`);

    logger.info(`[SessionManager] ✅ All checks passed for user: ${user.id}`);
    next();
  } catch (error: any) {
    logger.error(`[SessionManager] ❌ Session validation failed for user: ${(req as any).user?.id}, error: ${error.message}`, error.stack);
    if (error instanceof AuthenticationError) {
      throw error;
    }
    logger.error("Session manager error:", error);
    throw new AuthenticationError("Session validation failed");
  }
};
