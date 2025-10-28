/**
 * User Controller
 * Handles user profile and authentication state operations
 */

import type { Request, Response } from "express";
import { Op } from "sequelize";
import logger from "../../../config/logger.js";
import { AuthenticationError } from "../../../utils/standardErrors.js";
import { sendSuccess } from "../../../utils/responseHelpers.js";
import { User } from "../../../models/index.js";

/**
 * Get current user info
 * Returns user data from valid access token
 */
export const getMe = async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;

    if (!user) {
      throw new AuthenticationError("User not found");
    }

    // Get fresh user data from database
    const userData = await User.findByPk(user.id, {
      attributes: { exclude: ["password"] },
    });

    if (!userData || userData.status !== "active") {
      throw new AuthenticationError("User not found or inactive");
    }

    logger.debug("[Profile Debug] user", { userId: userData.id, role: userData.role });

    // Create consistent user response object
    const userResponse = {
      id: userData.id,
      username: userData.username,
      name: userData.name || userData.username,
      email: userData.email || `${userData.username}@example.com`,
      role: userData.role,
      limitKodeBA: userData.limit_kode_ba,
      kdkanwil: userData.kd_kanwil,
      kdkppn: userData.kd_kppn,
      nmkanwil: userData.nm_kanwil,
      nmkppn: userData.nm_kppn,
      status: userData.status,
      createdAt: (userData as any).createdAt || (userData as any).created_at,
    };

    logger.debug("[Profile Debug] response built", { userId: userData.id, role: userData.role });

    return sendSuccess(res, { user: userResponse });
  } catch (error: any) {
    if (error instanceof AuthenticationError) {
      throw error;
    }
    logger.error("Get user failed:", error);
    throw new AuthenticationError("Failed to get user information");
  }
};

/**
 * Session validation endpoint
 * Validates current session and returns session status
 */
export const validateSession = async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const tokenHash = (req as any).tokenHash as string | undefined;

    const includeParam = String(req.query?.include ?? "").toLowerCase();
    const includeUser = includeParam === "user" || includeParam === "1" || includeParam === "true";

    logger.info(`[validateSession] Called - Path: ${req.path}, User: ${user?.id}, TokenHash: ${tokenHash?.slice(0, 12)}..., IncludeUser: ${includeUser}`);

    if (!user) {
      logger.warn(`[validateSession] ❌ No user in request`);
      return sendSuccess(res, {
        valid: false,
        user: null,
        reason: "No valid session",
      });
    }

    // Check if token is blacklisted FIRST (before any other checks)
    if (tokenHash) {
      logger.info(`[validateSession] Checking blacklist for token: ${tokenHash.slice(0, 12)}...`);
      const { TokenBlacklistService } = await import("../../../services/tokenBlacklist.service.js");
      const blacklistEntry = await TokenBlacklistService.isBlacklisted(tokenHash);
      if (blacklistEntry) {
        logger.info(`[validateSession] ❌ Token blacklisted for user ${user.id}, reason: ${blacklistEntry.reason}`);
        return sendSuccess(res, {
          valid: false,
          user: null,
          reason: "Token has been revoked",
        });
      }
      logger.info(`[validateSession] ✅ Token not blacklisted`);
    }

    // Cache-first validation
    let isValid = false;
    try {
      if (tokenHash) {
        logger.info(`[validateSession] Checking cache - token_active:${tokenHash.slice(0, 12)}...`);
        const activeUserId = await sessionCache.get(`token_active:${tokenHash}`);
        logger.info(`[validateSession] Cache check - token_active result: ${activeUserId}`);

        logger.info(`[validateSession] Checking cache - user_session:${user.id}`);
        const currentMap = await sessionCache.get(`user_session:${user.id}`);
        logger.info(`[validateSession] Cache check - user_session result: ${currentMap?.slice(0, 12) ?? 'null'}...`);

        if (
          activeUserId === String(user.id) &&
          typeof currentMap === "string" &&
          currentMap === tokenHash
        ) {
          logger.info(`[validateSession] ✅ Cache validation PASSED`);
          isValid = true;
        } else {
          logger.info(`[validateSession] ⚠️ Cache validation FAILED - activeUserId match: ${activeUserId === String(user.id)}, currentMap match: ${currentMap === tokenHash}`);
        }
      }
    } catch (e: any) {
      logger.warn(`[validateSession] Cache validation failed: ${e.message}`);
    }

    // Fallback to database if cache fails
    if (!isValid && tokenHash) {
      logger.info(`[validateSession] DB fallback - querying sessions table for token: ${tokenHash.slice(0, 12)}...`);
      const { Session } = await import("../../../models/index.js");
      const activeSession = await Session.findOne({
        where: {
          token_hash: tokenHash,
          user_id: user.id,
          is_active: true,
          expires_at: { [Op.gt]: new Date() },
        },
      });

      logger.info(`[validateSession] DB query result - Session found: ${!!activeSession}, ID: ${activeSession?.id}, is_active: ${activeSession?.is_active}`);

      if (!activeSession) {
        logger.warn(`[validateSession] ❌ No active session found in database`);
        return sendSuccess(res, {
          valid: false,
          user: null,
          reason: "Session has been invalidated",
        });
      }

      logger.info(`[validateSession] ✅ DB session found and valid - SessionID: ${activeSession.id}, LastActivity: ${activeSession.last_activity}`);

      // Update last activity
      await Session.update({ last_activity: new Date() }, { where: { id: activeSession.id } });
      isValid = true;
      logger.info(`[validateSession] ✅ Updated last_activity in database`);
    }

    if (!isValid) {
      logger.warn(`[validateSession] ❌ Session validation FAILED - No valid session found`);
      return sendSuccess(res, {
        valid: false,
        user: null,
        reason: "Invalid session",
      });
    }

    logger.info(`[validateSession] ✅ Session validation PASSED`);

    // Return lightweight response by default
    if (!includeUser) {
      logger.info(`[validateSession] Returning lightweight response (valid: true)`);
      return sendSuccess(res, { valid: true });
    }

    // Fetch full user data if requested
    const userData = await User.findByPk(user.id, {
      attributes: { exclude: ["password"] },
    });

    logger.info(`[validateSession] Fetched user data - Found: ${!!userData}, Status: ${userData?.status}`);

    if (!userData || userData.status !== "active") {
      logger.warn(`[validateSession] ❌ User not found or inactive`);
      return sendSuccess(res, {
        valid: false,
        user: null,
        reason: "User not found or inactive",
      });
    }

    logger.info(`[validateSession] ✅ Returning success response with user data`);
    return sendSuccess(res, {
      valid: true,
      user: {
        id: userData.id,
        username: userData.username,
        name: userData.name,
        email: userData.email,
        role: userData.role,
        limitKodeBA: userData.limit_kode_ba,
        kdkanwil: userData.kd_kanwil,
        kdkppn: userData.kd_kppn,
        nmkanwil: userData.nm_kanwil,
        nmkppn: userData.nm_kppn,
        status: userData.status,
        createdAt: (userData as any).created_at,
      },
    });
  } catch (error: any) {
    logger.error("Session validation failed:", error);
    return sendSuccess(res, {
      valid: false,
      user: null,
      reason: "Validation error",
    });
  }
};

// Import sessionCache here to avoid circular dependencies
import { sessionCache } from "../services/session/config.js";