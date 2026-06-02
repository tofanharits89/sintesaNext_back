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
import { getSessionBySid } from "../../../services/infrastructure/session/sessionStore.js";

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
      throw new AuthenticationError("User account is not active");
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
      kdkanwil: userData.kdkanwil,
      kdkppn: userData.kdkppn,
      nmkanwil: userData.nmkanwil,
      nmkppn: userData.nmkppn,
      status: userData.status,
      createdAt: userData.createdAt,
      avatar: userData.avatar,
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

// Import sessionCache here to avoid circular dependencies
// No longer used: cache-based token mappings
