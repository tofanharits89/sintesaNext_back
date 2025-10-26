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
          await sessionCache.del(`user_refresh:${userId}`);
        }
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
 */
export const refreshToken = async (req: Request, res: Response) => {
  try {
    const refreshToken = req.cookies?.refresh_token;

    if (!refreshToken) {
      throw new AuthenticationError("Refresh token is required");
    }

    // Verify refresh token
    const { payload } = await verifyRefreshToken(refreshToken);

    // Get user from database
    const user = await User.findOne({
      where: { id: payload.userId, status: "active" },
    });

    if (!user) {
      throw new AuthenticationError("Invalid session");
    }

    const refreshHashRaw = crypto.createHash("sha256").update(refreshToken).digest("hex");

    // Verify refresh token against cache and database
    const currentRefresh = await sessionCache.get(`user_refresh:${user.id}`);
    
    if (!currentRefresh || currentRefresh !== refreshHashRaw) {
      const { Session } = await import("../../../models/index.js");
      const dbSession = await Session.findOne({
        where: {
          refresh_token_hash: refreshHashRaw,
          user_id: user.id,
          is_active: true,
        },
      });
      
      if (!dbSession) {
        throw new AuthenticationError("Session invalidated");
      }
    }

    // Validate session against database
    const { Session } = await import("../../../models/index.js");
    const { sha256Hex } = await import("../../../utils/tokenHash.js");
    const refreshHash = sha256Hex(refreshToken);
    const activeSessionRecord = await Session.findOne({
      where: {
        refresh_token_hash: refreshHash,
        user_id: user.id,
        is_active: true,
      },
    });

    if (!activeSessionRecord) {
      throw new AuthenticationError("Invalid session");
    }

    // Check timeout constraints
    const now = new Date();
    const expiresAt = activeSessionRecord.expires_at ? new Date(activeSessionRecord.expires_at) : null;
    
    if (expiresAt && expiresAt.getTime() <= now.getTime()) {
      await Session.update({ is_active: false }, { where: { id: activeSessionRecord.id } });
      throw new AuthenticationError("Session expired");
    }

    // Generate new tokens
    const { generateTokens } = await import("../../../utils/jwt.js");
    const { accessToken, refreshToken: rotatedRefreshToken } = await generateTokens({
      id: user.id,
      username: user.username,
      role: user.role,
    });

    const newAccessHash = crypto.createHash("sha256").update(accessToken.token).digest("hex");
    const newRefreshHash = crypto.createHash("sha256").update(rotatedRefreshToken.token).digest("hex");

    // Update session record
    await Session.update(
      {
        token_hash: newAccessHash,
        refresh_token_hash: newRefreshHash,
        last_activity: new Date(),
      },
      { where: { id: activeSessionRecord.id } },
    );

    // Update cache mappings
    const { getSessionConfig } = await import("../../../config/sessionConfig.js");
    const roleConfig = getSessionConfig(user.role);

    await Promise.all([
      sessionCache.set(`user_session:${user.id}`, newAccessHash, roleConfig.accessTokenTTL),
      sessionCache.set(`user_refresh:${user.id}`, newRefreshHash, roleConfig.refreshTokenTTL),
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