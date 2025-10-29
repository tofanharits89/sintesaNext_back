/**
 * User Controller
 * Handles user profile and authentication state operations
 */

import type { Request, Response } from "express";
import logger from "../../../config/logger.js";
import { AuthenticationError } from "../../../utils/standardErrors.js";
import { sendSuccess } from "../../../utils/responseHelpers.js";
import { User } from "../../../models/index.js";
import { COOKIE_NAMES } from "../../../config/cookies.js";
import { getSessionBySid } from "../../../services/sessionStore.js";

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
    const includeParam = String(req.query?.include ?? "").toLowerCase();
    const includeUser = includeParam === "user" || includeParam === "1" || includeParam === "true";

    const sid = req.cookies?.[COOKIE_NAMES.SID];
    if (!sid) {
      return sendSuccess(res, { valid: false, user: null, reason: "No session" });
    }
    const session = await getSessionBySid(String(sid));
    if (!session || Date.now() >= session.absoluteExpiresAt) {
      return sendSuccess(res, { valid: false, user: null, reason: "Session expired" });
    }

    if (!includeUser) return sendSuccess(res, { valid: true });

    const userData = await User.findByPk(session.userId, { attributes: { exclude: ["password"] } });
    if (!userData || userData.status !== 'active') {
      return sendSuccess(res, { valid: false, user: null, reason: "User not found or inactive" });
    }
    return sendSuccess(res, {
      valid: true,
      user: {
        id: userData.id,
        username: userData.username,
        name: userData.name,
        email: userData.email,
        role: userData.role,
        limitKodeBA: (userData as any).limit_kode_ba,
        kdkanwil: (userData as any).kd_kanwil,
        kdkppn: (userData as any).kd_kppn,
        nmkanwil: (userData as any).nm_kanwil,
        nmkppn: (userData as any).nm_kppn,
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
// No longer used: cache-based token mappings
