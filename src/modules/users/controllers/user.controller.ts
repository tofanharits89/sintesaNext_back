import type { Request, Response } from "express";
import fs from "fs";
import path from "path";
import { validatePasswordComprehensive, hashPassword } from '../../../utils/password.js';
import { User } from '../../../models/index.js';
import logger from '../../../config/logger.js';
import { Op } from "sequelize";
import {
  ValidationError,
  AuthenticationError,
  NotFoundError,
  DatabaseError,
  AuthorizationError,
} from '../../../utils/standardErrors.js';
import { handleControllerError, createControllerError } from '../../../utils/controllerHelpers.js';
import { mapUserFieldsToFrontend, mapUserFieldsToDatabase, mapUserArrayToFrontend } from '../../../utils/fieldMapper.js';
import { sendSuccess, sendCreated, sendNoContent } from '../../../utils/responseHelpers.js';
import { invalidateCache } from '../../../middleware/cacheMiddleware.js';
import { destroyUserSession } from '../../../services/infrastructure/session/sessionStore.js';
import { SocketManager } from '../../auth/services/session/socketManager.js';

/**
 * Get all users
 */
export const getAllUsers = async (req: Request, res: Response) => {
  try {
    // Build query based on user's role
    let where: any = {};

    // If user is kanwil_djpb, only show users from same kanwil
    if ((req as any).user.role === "kanwil_djpb" && (req as any).user.kdkanwil) {
      where.kdkanwil = (req as any).user.kdkanwil;
    }

    // If user is kppn, only show users from same kppn
    if ((req as any).user.role === "kppn" && (req as any).user.kdkppn) {
      where.kdkppn = (req as any).user.kdkppn;
    }

    const users = await (User as any).findAll({
      where,
      order: [["created_at", "DESC"]],
    });

    // Convert to JSON (automatically removes passwords) and map fields to frontend format
    const userData = mapUserArrayToFrontend(users.map((user: any) => user.toJSON()));

    return sendSuccess(res, userData);
  } catch (error: any) {
    throw createControllerError(error, "Failed to retrieve users");
  }
};

/**
 * Get admin and co-admin users for messaging
 */
export const getAdminUsers = async (req: Request, res: Response) => {
  try {
    const users = await (User as any).findAll({
      where: {
        role: ["super_admin", "co_admin"],
        status: "active",
      },
      order: [["name", "ASC"]],
    });

    // Convert to JSON and map fields to frontend format
    const userData = users.map((user: any) => {
      const mappedUser = mapUserFieldsToFrontend(user.toJSON());
      return {
        id: mappedUser.id,
        name: mappedUser.name,
        username: mappedUser.username,
        role: mappedUser.role,
        email: mappedUser.email,
      };
    });

    return sendSuccess(res, userData);
  } catch (error: any) {
    throw createControllerError(error, "Failed to retrieve admin users");
  }
};

/**
 * Get user by ID
 */
export const getUserById = async (req: Request, res: Response) => {
  try {
    const { id } = (req as any).params;
    const user = await (User as any).findByPk(id);

    if (!user) {
      throw new NotFoundError("User not found");
    }

    // Get user data without password and map fields to frontend format
    const userData = mapUserFieldsToFrontend(user.toJSON());

    return sendSuccess(res, userData);
  } catch (error: any) {
    throw createControllerError(error, "Failed to retrieve user");
  }
};

/**
 * Create new user
 */
export const createUser = async (req: Request, res: Response) => {
  try {
    const {
      name,
      username,
      email,
      password,
      role,
      limitKodeBA,
      kdkanwil,
      nmkanwil,
      kdkppn,
      nmkppn,
      status = "active",
    } = (req as any).body;

    // Validate required fields
    if (!name || !username || !email || !password || !role) {
      throw new ValidationError("Missing required fields: name, username, email, password, role");
    }

    // Enforce comprehensive password policy (no userId for new users)
    const pwd = password || "";
    const passwordValidation = await validatePasswordComprehensive(pwd);
    if (!passwordValidation.isValid) {
      throw new ValidationError("Password does not meet security requirements", {
        details: passwordValidation.errors,
        warnings: passwordValidation.warnings,
        strength: passwordValidation.strength,
      } as any);
    }

    // Log warnings if any (e.g., password in breach database but not critical)
    if (passwordValidation.warnings.length > 0) {
      logger.warn(`Password warnings for new user ${username}:`, passwordValidation.warnings);
    }

    // Check if username already exists
    const existingUser = await (User as any).findOne({ where: { username } });
    if (existingUser) {
      throw new ValidationError("Username already exists", {
        field: "username",
      } as any);
    }

    // Check if email already exists
    const existingEmail = await (User as any).findOne({ where: { email } });
    if (existingEmail) {
      throw new ValidationError("Email already exists", {
        field: "email",
      } as any);
    }

    // Create user data (password will be hashed by model hook)
    const userData: any = {
      name,
      username,
      email,
      password, // Will be hashed automatically
      role,
      status,
    };

    // Add optional fields if provided (using camelCase for database)
    if (limitKodeBA) userData.limit_kode_ba = limitKodeBA;
    if (kdkanwil) userData.kdkanwil = kdkanwil;
    if (nmkanwil) userData.nmkanwil = nmkanwil;
    if (kdkppn) userData.kdkppn = kdkppn;
    if (nmkppn) userData.nmkppn = nmkppn;

    // Create user
    const newUser = await (User as any).create(userData);

    // Password history saving removed - users can now reuse passwords

    // Get user data without password and map fields to frontend format
    const userWithoutPassword = mapUserFieldsToFrontend(newUser.toJSON());

    logger.info(`New user created: ${username} by ${(req as any).user.username}`);

    // Invalidate user list cache to ensure fresh list (more specific pattern)
    try { invalidateCache('users'); } catch {}

    return sendCreated(res, userWithoutPassword, "User created successfully");
  } catch (error: any) {
    if (error instanceof ValidationError) {
      throw error;
    }
    throw createControllerError(error, "Failed to create user");
  }
};

/**
 * Update user
 */
export const updateUser = async (req: Request, res: Response) => {
  try {
    const { id } = (req as any).params;
    const updates = (req as any).body;

    // Check if user exists
    const existingUser = await (User as any).findByPk(id);
    if (!existingUser) {
      throw new NotFoundError("User not found");
    }

    // Don't allow updating certain fields
    delete (updates as any).id;
    delete (updates as any).created_at;
    delete (updates as any).createdAt;

    // Map camelCase frontend fields to snake_case database fields
    const dbUpdates = mapUserFieldsToDatabase(updates);

    // If updating username, check if it's already taken
    if ((dbUpdates as any).username && (dbUpdates as any).username !== (existingUser as any).username) {
      const usernameExists = await (User as any).findOne({
        where: {
          username: (dbUpdates as any).username,
          id: { [Op.ne]: id },
        },
      });
      if (usernameExists) {
        throw new ValidationError("Username already exists", {
          field: "username",
        } as any);
      }
    }

    // If updating email, check if it's already taken
    if ((dbUpdates as any).email && (dbUpdates as any).email !== (existingUser as any).email) {
      const emailExists = await (User as any).findOne({
        where: {
          email: (dbUpdates as any).email,
          id: { [Op.ne]: id },
        },
      });
      if (emailExists) {
        throw new ValidationError("Email already exists", {
          field: "email",
        } as any);
      }
    }

    // Enforce comprehensive password policy on update if password provided
    if ((dbUpdates as any).password !== undefined) {
      const passwordValidation = await validatePasswordComprehensive(
        (dbUpdates as any).password,
        id // Pass id directly (it's already a UUID string)
      );
      if (!passwordValidation.isValid) {
        throw new ValidationError("Password does not meet security requirements", {
          details: passwordValidation.errors,
          warnings: passwordValidation.warnings,
          strength: passwordValidation.strength,
        } as any);
      }

      // Log warnings if any
      if (passwordValidation.warnings.length > 0) {
        logger.warn(`Password warnings for user ${existingUser.username}:`, passwordValidation.warnings);
      }
    }

    // Update user (password will be hashed by model hook if provided)
    await (existingUser as any).update(dbUpdates);

    // 🔒 CRITICAL: Invalidate all sessions when password changes
    if ((dbUpdates as any).password !== undefined) {
      await destroyUserSession(existingUser.id);
      await SocketManager.disconnectUserSockets(existingUser.id, "PASSWORD_CHANGED");
      logger.info(`All sessions invalidated for user ${(existingUser as any).username} due to password change`);
    }

    // Password history saving removed - users can now reuse passwords

    // Get updated user data without password
    const userWithoutPassword = mapUserFieldsToFrontend((existingUser as any).toJSON());

    logger.info(`User updated: ${(existingUser as any).username} by ${(req as any).user.username}`);

    // Invalidate user list cache to ensure fresh list (more specific pattern)
    try { invalidateCache('users'); } catch {}

    return sendSuccess(res, userWithoutPassword, "User updated successfully");
  } catch (error: any) {
    if (error instanceof ValidationError || error instanceof NotFoundError) {
      throw error;
    }
    throw createControllerError(error, "Failed to update user");
  }
};

/**
 * Delete user
 */
export const deleteUser = async (req: Request, res: Response) => {
  try {
    const { id } = (req as any).params;

    // Check if user exists
    const user = await (User as any).findByPk(id);
    if (!user) {
      throw new NotFoundError("User not found");
    }

    // Don't allow deleting super admin
    if ((user as any).role === "super_admin" && (req as any).user.role !== "super_admin") {
      throw new AuthorizationError("Cannot delete super admin user");
    }

    // Don't allow users to delete themselves
    if ((user as any).id === (req as any).user.id) {
      throw new ValidationError("Cannot delete your own account");
    }

    // Delete user (sessions will be deleted by cascade)
    await (user as any).destroy();

    logger.info(`User deleted: ${(user as any).username} by ${(req as any).user.username}`);

    // Invalidate user list cache to ensure fresh list (more specific pattern)
    try { invalidateCache('users'); } catch {}

    return sendNoContent(res);
  } catch (error: any) {
    if (
      error instanceof ValidationError ||
      error instanceof NotFoundError ||
      error instanceof AuthorizationError
    ) {
      throw error;
    }
    throw createControllerError(error, "Failed to delete user");
  }
};

/**
 * Update user profile (own profile)
 */
export const updateProfile = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.id;
    const updates = (req as any).body;

    // Only allow updating certain fields for own profile
    const allowedFields = ["name", "email", "password", "allowMultiSession", "avatar"] as string[];

    // If user has permission, allow updating more fields
    if ((req as any).user.role === "super_admin" || (req as any).user.role === "co_admin") {
      allowedFields.push("limitKodeBA", "kdkanwil", "nmkanwil", "kdkppn", "nmkppn");
    }

    // Filter out non-allowed fields
    const filteredUpdates: any = {};
    allowedFields.forEach((field) => {
      if ((updates as any)[field] !== undefined) {
        filteredUpdates[field] = (updates as any)[field];
      }
    });

    // Map camelCase frontend fields to snake_case database fields
    const dbUpdates = mapUserFieldsToDatabase(filteredUpdates);

    // Get current user
    const user = await (User as any).findByPk(userId);
    if (!user) {
      throw new NotFoundError("User not found");
    }

    // If updating email, check if it's already taken
    if ((dbUpdates as any).email && (dbUpdates as any).email !== (user as any).email) {
      const emailExists = await (User as any).findOne({
        where: {
          email: (dbUpdates as any).email,
          id: { [Op.ne]: userId },
        },
      });
      if (emailExists) {
        throw new ValidationError("Email already exists", {
          field: "email",
        } as any);
      }
    }

    // Enforce comprehensive password policy on profile update if password provided
    if ((dbUpdates as any).password !== undefined) {
      const passwordValidation = await validatePasswordComprehensive(
        (dbUpdates as any).password,
        userId
      );
      if (!passwordValidation.isValid) {
        throw new ValidationError("Password does not meet security requirements", {
          details: passwordValidation.errors,
          warnings: passwordValidation.warnings,
          strength: passwordValidation.strength,
        } as any);
      }

      // Log warnings if any
      if (passwordValidation.warnings.length > 0) {
        logger.warn(`Password warnings for user ${user.username}:`, passwordValidation.warnings);
      }
    }

    // Update user (password will be hashed by model hook if provided)
    await (user as any).update(dbUpdates);

    // 🔒 CRITICAL: Invalidate all sessions when password changes
    if ((dbUpdates as any).password !== undefined) {
      await destroyUserSession(user.id);
      await SocketManager.disconnectUserSockets(user.id, "PASSWORD_CHANGED");
      logger.info(`All sessions invalidated for user ${user.username} due to password change`);
    }

    // Password history saving removed - users can now reuse passwords

    // Get updated user data without password
    const userWithoutPassword = mapUserFieldsToFrontend((user as any).toJSON());

    logger.info(`Profile updated: ${(req as any).user.username}`);

    return sendSuccess(res, userWithoutPassword, "Profile updated successfully");
  } catch (error: any) {
    if (error instanceof ValidationError || error instanceof NotFoundError) {
      throw error;
    }
    throw createControllerError(error, "Failed to update profile");
  }
};

/**
 * Upload profile avatar
 */
export const uploadAvatar = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.id;
    const file = req.file;

    if (!file) {
      throw new ValidationError("Harap pilih file gambar");
    }

    const user = await (User as any).findByPk(userId);
    if (!user) {
      throw new NotFoundError("User not found");
    }

    // Delete previous avatar file if exists
    if (user.avatar) {
      const parts = user.avatar.split("/uploads/");
      if (parts.length > 1) {
        const relativeFilePath = path.join(process.cwd(), "uploads", parts[1]);
        if (fs.existsSync(relativeFilePath)) {
          try {
            fs.unlinkSync(relativeFilePath);
          } catch (err) {
            logger.error(`Failed to delete previous avatar file: ${relativeFilePath}`, err);
          }
        }
      }
    }

    // Stored path in DB (API prefix /api/v1 is used)
    const avatarPath = `/api/v1/uploads/avatar/${file.filename}`;

    await user.update({ avatar: avatarPath });

    logger.info(`Avatar uploaded for user ${user.username}: ${avatarPath}`);

    return sendSuccess(res, { avatar: avatarPath }, "Avatar berhasil diunggah");
  } catch (error: any) {
    if (error instanceof ValidationError || error instanceof NotFoundError) {
      throw error;
    }
    throw createControllerError(error, "Failed to upload avatar");
  }
};

/**
 * Delete profile avatar
 */
export const deleteAvatar = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.id;
    const user = await (User as any).findByPk(userId);
    if (!user) {
      throw new NotFoundError("User not found");
    }

    if (user.avatar) {
      const parts = user.avatar.split("/uploads/");
      if (parts.length > 1) {
        const relativeFilePath = path.join(process.cwd(), "uploads", parts[1]);
        if (fs.existsSync(relativeFilePath)) {
          try {
            fs.unlinkSync(relativeFilePath);
          } catch (err) {
            logger.error(`Failed to delete avatar file: ${relativeFilePath}`, err);
          }
        }
      }
      await user.update({ avatar: null });
      logger.info(`Avatar deleted for user ${user.username}`);
    }

    return sendSuccess(res, { avatar: null }, "Avatar berhasil dihapus");
  } catch (error: any) {
    if (error instanceof NotFoundError) {
      throw error;
    }
    throw createControllerError(error, "Failed to delete avatar");
  }
};
