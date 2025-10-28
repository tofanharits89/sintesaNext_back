/**
 * Session Controller
 * Handles session management operations
 */

import type { Request, Response } from "express";
import { Op } from "sequelize";
import logger from "../../../config/logger.js";
import { AuthenticationError } from "../../../utils/standardErrors.js";
import { sendSuccess } from "../../../utils/responseHelpers.js";
import { verifyRefreshToken, JWTError } from "../../../utils/jwt.js";
import { CookieManager } from "../../../config/cookies.js";
import { User } from "../../../models/index.js";
import crypto from "crypto";
import { sessionCache } from "../services/session/config.js";
import { TokenBlacklistService } from "../../../services/tokenBlacklist.service.js";
import { sha256Hex } from "../../../utils/tokenHash.js";
import {
  createSessionCSRFToken,
  createTokenIdentifier,
  clearSessionCSRF,
} from "../../../utils/csrfUnified.js";

/**
 * Logout endpoint
 * Clears HTTP-only cookies and invalidates session
 */
export const logout = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const token = (req as any).tokenHash;
    const refreshTokenCookie = req.cookies?.refresh_token;

    // Blacklist access token immediately (token is already a SHA-256 hash)
    if (token && token.length === 64) {
      const accessTokenHash = token;
      await TokenBlacklistService.blacklistToken(
        accessTokenHash,
        7 * 24 * 60 * 60, // 7 days
        "User logout",
        userId,
        "access",
      );
      logger.info(`Access token blacklisted for user: ${userId}`);
    }

    // Blacklist refresh token if available
    if (refreshTokenCookie) {
      const refreshTokenHash = sha256Hex(refreshTokenCookie);
      await TokenBlacklistService.blacklistToken(
        refreshTokenHash,
        7 * 24 * 60 * 60, // 7 days
        "User logout",
        userId,
        "refresh",
      );
      logger.info(`Refresh token blacklisted for user: ${userId}`);
    }

    // Invalidate session in database
    if (token) {
      const { Session } = await import("../../../models/index.js");
      await Session.update(
        { is_active: false },
        {
          where: {
            token_hash: token,
            is_active: true,
          },
        },
      );
    }

    // Clear HTTP-only cookies
    CookieManager.clearAuthCookies(res);

    // Clear stored CSRF tokens
    if (typeof token === "string" && token.length === 64) {
      await clearSessionCSRF(createTokenIdentifier(token));
    }

    // Clear session cache mappings
    if (userId) {
      try {
        const sessionValue = await sessionCache.get(`user_session:${userId}`);
        if (typeof sessionValue === "string" && sessionValue.length === 64 && sessionValue === token) {
          await sessionCache.del(`user_session:${userId}`);
        }
        // Clear all refresh token variations via pattern (user_refresh:userId:refreshHash)
        try {
          const { cache } = await import("../../../services/cache.js");
          await cache.clearPattern(`session:user_refresh:${userId}:*`);
        } catch {}
      } catch (e: any) {
        logger.warn(`Failed to read session mapping for ${userId}: ${e.message}`);
      }
    }

    if (typeof token === "string" && token.length === 64) {
      try {
        await sessionCache.del(`token_active:${token}`);
      } catch (e: any) {
        logger.warn(`Failed to clear token_active mapping: ${e.message}`);
      }
    }

    // Add cache-busting headers
    (res as any).set({
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
      Pragma: "no-cache",
      Expires: "0",
    });

    logger.info(`Logout successful for user: ${userId || "unknown"}`);

    return sendSuccess(res, {}, "Logout successful");
  } catch (error: any) {
    logger.error("Logout failed:", error);
    CookieManager.clearAuthCookies(res);
    return sendSuccess(res, {}, "Logout completed");
  }
};

/**
 * Refresh token endpoint
 * Issues new access token using valid refresh token
 * CRITICAL FIX: Implements atomic refresh token validation to prevent race conditions
 */
export const refreshToken = async (req: Request, res: Response) => {
  const refreshTokenCookie = req.cookies?.refresh_token;

  if (!refreshTokenCookie) {
    throw new AuthenticationError("Refresh token is required");
  }

  try {
    // Step 1: Verify refresh token signature and check blacklist atomically
    // SECURITY FIX: Check blacklist BEFORE verifying refresh token to eliminate race condition
    const { validateRefreshTokenWithBlacklist } = await import("../../../utils/tokenValidator.js");
    const validationResult = await validateRefreshTokenWithBlacklist(refreshTokenCookie, {
      requireActive: true,
      checkBlacklist: true,
    });

    if (!validationResult.valid) {
      if (validationResult.errorType === "BLACKLISTED") {
        throw new AuthenticationError("Refresh token has been revoked");
      }
      if (validationResult.errorType === "EXPIRED") {
        throw new AuthenticationError("Refresh token expired");
      }
      throw new AuthenticationError("Invalid refresh token");
    }

    const payload = validationResult.payload as import("../../../utils/jwt.js").RefreshTokenPayload;
    const refreshHash = validationResult.tokenHash!;

    // Step 3: Get user from database
    const user = await User.findOne({
      where: { id: payload.userId, status: "active" },
    });

    if (!user) {
      throw new AuthenticationError("Invalid session");
    }

    // Step 4: CRITICAL FIX - Atomic check-and-delete refresh token
    // This prevents race conditions where multiple concurrent requests
    // could use the same refresh token successfully
    // SECURITY NOTE: refreshHash already calculated by validateRefreshTokenWithBlacklist
    const cacheKey = `user_refresh:${user.id}:${refreshHash}`;
    const atomicDeleted = await sessionCache.del(cacheKey);

    if (!atomicDeleted) {
      logger.warn(`Refresh token reuse attempt blocked for user: ${user.id}`);
      throw new AuthenticationError("Refresh token already used or invalid");
    }

    // Step 5: Validate session against database
    const { Session } = await import("../../../models/index.js");
    const activeSessionRecord = await Session.findOne({
      where: {
        refresh_token_hash: refreshHash,
        user_id: user.id,
        is_active: true,
      },
    });

    if (!activeSessionRecord) {
      logger.warn(`Session not found or inactive during refresh for user: ${user.id}`);
      throw new AuthenticationError("Session invalidated");
    }

    // Get current refresh token version and validate
    const currentVersion = activeSessionRecord.refresh_token_version || 1;
    if (payload.version !== currentVersion) {
      logger.warn(
        `Refresh token version mismatch for user: ${user.id}. Token version: ${payload.version}, Session version: ${currentVersion}`,
      );
      throw new AuthenticationError("Token version mismatch - token may be stale");
    }

    // Check timeout constraints
    const now = new Date();
    const expiresAt = activeSessionRecord.expires_at ? new Date(activeSessionRecord.expires_at) : null;
    
    if (expiresAt && expiresAt.getTime() <= now.getTime()) {
      await Session.update({ is_active: false }, { where: { id: activeSessionRecord.id } });
      throw new AuthenticationError("Session expired");
    }

    // Generate new tokens with incremented version
    const newVersion = currentVersion + 1;
    const { generateAccessToken, generateRefreshToken } = await import("../../../utils/jwt.js");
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

    // Update session record with new version
    await Session.update(
      {
        token_hash: newAccessHash,
        refresh_token_hash: newRefreshHash,
        refresh_token_version: newVersion,
        last_activity: new Date(),
      },
      { where: { id: activeSessionRecord.id } },
    );

    // Update cache mappings with new tokens
    const { getSessionConfig } = await import("../../../config/sessionConfig.js");
    const roleConfig = getSessionConfig(user.role);

    await Promise.all([
      sessionCache.set(`user_session:${user.id}`, newAccessHash, roleConfig.accessTokenTTL),
      // Use the new atomic key pattern for refresh tokens
      sessionCache.set(`user_refresh:${user.id}:${newRefreshHash}`, user.id, roleConfig.refreshTokenTTL),
      sessionCache.set(`token_active:${newAccessHash}`, user.id, roleConfig.accessTokenTTL),
    ]);

    // Set HTTP-only cookies
    CookieManager.setAuthCookies(res, accessToken.token, rotatedRefreshToken.token);

    // Set new CSRF token
    const csrfIdentifier = createTokenIdentifier(newAccessHash);
    const csrfToken = await createSessionCSRFToken(csrfIdentifier);
    CookieManager.setCSRFToken(res, csrfToken);
    CookieManager.clearCSRFSession(res);

    return sendSuccess(res, { csrfToken }, "Token refreshed successfully");
  } catch (error: any) {
    if (error instanceof AuthenticationError || error instanceof JWTError) {
      throw error;
    }
    logger.error("Token refresh failed:", error);
    throw new AuthenticationError("Token refresh failed");
  }
};
