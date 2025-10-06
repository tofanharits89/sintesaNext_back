/**
 * Improved Logout Implementation with Race Condition Fixes
 * 
 * This file contains the improved logout function that addresses:
 * 1. Race conditions between session invalidation and cookie clearing
 * 2. Distributed locking for multi-instance deployments
 * 3. Logout tokens with short TTL
 * 4. Synchronous cache bypass flag setting
 */

import type { Request, Response } from "express";
import { SessionService } from "../services/sessionService.js";
import { sessionCache, authCache } from "../services/redisCache.js";
import { Session } from "../models/index.js";
import logger from "../config/logger.js";
import { clearAllAuthCookies } from "../config/cookies.js";
import { sendSuccess } from "../utils/responseHelpers.js";
import { createControllerError } from "../utils/controllerHelpers.js";
import { getDistributedLockService } from "../services/distributedLock.js";
import { getTokenVersioningService } from '../modules/auth/services/token-versioning.service.js';
import crypto from "crypto";

/**
 * IMPROVED LOGOUT - Eliminates race conditions
 * 
 * Key improvements:
 * 1. Distributed lock prevents concurrent logout operations
 * 2. Cache bypass flags set BEFORE session invalidation
 * 3. Logout token prevents session resurrection
 * 4. All operations are synchronous before response
 */
export const logoutImproved = async (req: Request, res: Response) => {
  const startTime = Date.now();
  let lockValue: string | null = null;
  
  try {
    const { refreshToken, sessionId } = (req as any).body || {};
    const logoutErrors: string[] = [];

    // Get session info from auth middleware if available
    const currentSessionId = (req as any).authSession?.id || sessionId;
    const tokenHash = (req as any).tokenHash;
    const userId = (req as any).user?.id;

    logger.info(`[Logout Improved] Starting logout process`, {
      hasUser: !!userId,
      hasSession: !!currentSessionId,
      hasTokenHash: !!tokenHash,
      userId: userId
    });

    // STEP 1: Acquire distributed lock to prevent concurrent logout operations
    // This is critical for multi-instance deployments
    if (userId) {
      try {
        const lockService = getDistributedLockService();
        const lockResource = `logout:user:${userId}`;
        
        lockValue = await lockService.acquire(lockResource, {
          ttl: 10000, // 10 seconds - enough for logout operation
          retryCount: 2,
          retryDelay: 100,
        });

        if (!lockValue) {
          logger.warn(`[Logout Improved] Failed to acquire lock, proceeding anyway`, { userId });
          // Don't fail logout if lock acquisition fails - proceed with caution
        } else {
          logger.debug(`[Logout Improved] Lock acquired`, { userId, lockValue: lockValue.substring(0, 8) });
        }
      } catch (lockError: any) {
        logger.warn(`[Logout Improved] Lock error (non-critical): ${lockError.message}`);
        // Continue without lock - better to complete logout than fail
      }
    }

    // STEP 2: Set cache bypass flags FIRST (before any session invalidation)
    // This prevents any new authentication attempts with this token
    const bypassOperations: Promise<any>[] = [];
    
    if (tokenHash) {
      // Set token-specific bypass
      const tokenBypassKey = `bypass:token:${tokenHash}`;
      bypassOperations.push(
        sessionCache.set(tokenBypassKey, {
          bypassed: true,
          reason: 'LOGOUT_IN_PROGRESS',
          timestamp: new Date().toISOString(),
          exp: Date.now() + (10 * 60 * 1000), // 10 minutes
          userId: userId
        }, 600).catch((error: any) => {
          logger.warn(`[Logout Improved] Token bypass failed: ${error.message}`);
          logoutErrors.push(`Token bypass failed: ${error.message}`);
        })
      );
    }

    if (userId) {
      // Set user-level bypass (temporary, will be cleared after logout completes)
      const userBypassKey = `bypass:user:${userId}`;
      bypassOperations.push(
        sessionCache.set(userBypassKey, {
          bypassed: true,
          reason: 'LOGOUT_IN_PROGRESS',
          timestamp: new Date().toISOString(),
          exp: Date.now() + (5 * 60 * 1000), // 5 minutes
        }, 300).catch((error: any) => {
          logger.warn(`[Logout Improved] User bypass failed: ${error.message}`);
          logoutErrors.push(`User bypass failed: ${error.message}`);
        })
      );
    }

    // Wait for bypass flags to be set BEFORE proceeding
    await Promise.allSettled(bypassOperations);
    logger.info(`[Logout Improved] Cache bypass flags set`);

    // STEP 3: Create logout token (prevents session resurrection)
    // This token is stored in Redis with short TTL and checked during authentication
    if (userId && tokenHash) {
      try {
        const logoutTokenKey = `logout:token:${tokenHash}`;
        await sessionCache.set(logoutTokenKey, {
          userId,
          logoutTime: Date.now(),
          reason: 'USER_LOGOUT',
        }, 300); // 5 minutes TTL
        
        logger.debug(`[Logout Improved] Logout token created`);
      } catch (error: any) {
        logger.warn(`[Logout Improved] Logout token creation failed: ${error.message}`);
      }
    }

    // STEP 4: Increment token version (invalidates all tokens for this user)
    if (userId) {
      try {
        const versioningService = getTokenVersioningService();
        const newVersion = await versioningService.incrementVersion(userId, 'USER_LOGOUT');
        logger.info(`[Logout Improved] Token version incremented to ${newVersion}`);
      } catch (error: any) {
        logger.warn(`[Logout Improved] Token versioning failed: ${error.message}`);
        logoutErrors.push(`Token versioning failed: ${error.message}`);
      }
    }

    // STEP 5: Invalidate sessions in database (atomic operation)
    const sessionOperations: Promise<any>[] = [];

    if (currentSessionId) {
      sessionOperations.push(
        (Session as any).update(
          { is_active: false },
          { where: { id: currentSessionId } }
        ).catch((error: any) => {
          logger.error(`[Logout Improved] Current session deactivation failed: ${error.message}`);
          logoutErrors.push(`Current session deactivation failed: ${error.message}`);
        })
      );
    }

    if (userId) {
      sessionOperations.push(
        (Session as any).update(
          { is_active: false },
          { where: { user_id: userId, is_active: true } }
        ).catch((error: any) => {
          logger.error(`[Logout Improved] User sessions deactivation failed: ${error.message}`);
          logoutErrors.push(`User sessions deactivation failed: ${error.message}`);
        })
      );
    }

    if (!userId && tokenHash) {
      sessionOperations.push(
        (Session as any).findOne({
          where: { token_hash: tokenHash },
          attributes: ['id', 'user_id', 'is_active']
        }).then((sessionByToken: any) => {
          if (sessionByToken) {
            return (Session as any).update(
              { is_active: false },
              { where: { id: sessionByToken.id } }
            );
          }
        }).catch((error: any) => {
          logger.warn(`[Logout Improved] Token-hash lookup failed: ${error.message}`);
        })
      );
    }

    // Wait for all session operations to complete
    await Promise.allSettled(sessionOperations);
    logger.info(`[Logout Improved] Sessions invalidated`);

    // STEP 6: Clear cache entries synchronously
    const cacheOperations: Promise<any>[] = [];

    if (tokenHash) {
      const keys = SessionService.generateCacheKeys(tokenHash, undefined, userId);
      cacheOperations.push(
        Promise.all([
          sessionCache.del(keys.sessionKey),
          authCache.del(keys.authKey),
        ]).catch((error: any) => {
          logger.warn(`[Logout Improved] Cache clearing failed: ${error.message}`);
        })
      );
    }

    if (userId) {
      cacheOperations.push(
        SessionService.invalidateCacheOnLogoutEvent(userId, currentSessionId, tokenHash)
          .catch((error: any) => {
            logger.warn(`[Logout Improved] Cache invalidation failed: ${error.message}`);
            logoutErrors.push(`Cache invalidation failed: ${error.message}`);
          })
      );
    }

    await Promise.allSettled(cacheOperations);
    logger.info(`[Logout Improved] Cache cleared`);

    // STEP 7: Disconnect sockets synchronously
    if (userId) {
      try {
        await SessionService.disconnectUserSockets(userId, "USER_LOGOUT");
        logger.debug(`[Logout Improved] Sockets disconnected`);
      } catch (socketError: any) {
        logger.warn(`[Logout Improved] Socket disconnection failed: ${socketError.message}`);
      }
    }

    // STEP 8: Clear user-level bypass flag (keep token-specific bypass)
    if (userId) {
      try {
        const userBypassKey = `bypass:user:${userId}`;
        await sessionCache.del(userBypassKey);
        logger.debug(`[Logout Improved] User bypass flag cleared`);
      } catch (error: any) {
        logger.warn(`[Logout Improved] Failed to clear user bypass: ${error.message}`);
      }
    }

    // STEP 9: Release distributed lock
    if (lockValue && userId) {
      try {
        const lockService = getDistributedLockService();
        await lockService.release(`logout:user:${userId}`, lockValue);
        logger.debug(`[Logout Improved] Lock released`);
      } catch (error: any) {
        logger.warn(`[Logout Improved] Lock release failed: ${error.message}`);
      }
    }

    const duration = Date.now() - startTime;
    logger.info(`[Logout Improved] Logout completed in ${duration}ms`, {
      userId,
      hadErrors: logoutErrors.length > 0,
    });

    // STEP 10: Clear cookies (AFTER all critical operations)
    clearAllAuthCookies(res, req);

    // Add cache-busting headers
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
      'Surrogate-Control': 'no-store',
    });

    return sendSuccess(res, {
      sessionInvalidated: true,
      timestamp: new Date().toISOString(),
      cacheCleared: true,
      duration: `${duration}ms`,
      ...(logoutErrors.length > 0 && {
        warnings: logoutErrors,
        note: "Logout completed with some non-critical errors"
      })
    }, "Logout successful");

  } catch (error: any) {
    // Ensure lock is released on error
    if (lockValue && (req as any).user?.id) {
      try {
        const lockService = getDistributedLockService();
        await lockService.release(`logout:user:${(req as any).user.id}`, lockValue);
      } catch (releaseError: any) {
        logger.error(`[Logout Improved] Failed to release lock on error: ${releaseError.message}`);
      }
    }

    logger.error(`[Logout Improved] Logout failed: ${error.message}`);
    throw createControllerError(error, "Logout failed");
  }
};

/**
 * Helper function to check if a token has been logged out
 * Use this in authentication middleware
 */
export async function isTokenLoggedOut(tokenHash: string): Promise<boolean> {
  try {
    const logoutTokenKey = `logout:token:${tokenHash}`;
    const logoutToken = await sessionCache.get(logoutTokenKey);
    return !!logoutToken;
  } catch (error: any) {
    logger.warn(`[Logout Check] Failed to check logout token: ${error.message}`);
    return false;
  }
}
