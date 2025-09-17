import { validatePasswordStrength } from "../utils/password.ts";
import { User } from "../models/index.ts";
import logger from "../config/logger.ts";
import { Op } from "sequelize";
import {
  ValidationError,
  AuthenticationError,
  NotFoundError,
  DatabaseError,
  AuthorizationError,
} from "../utils/standardErrors.ts";
import { handleControllerError, createControllerError } from "../utils/controllerHelpers.js";
import { mapUserFieldsToFrontend, mapUserFieldsToDatabase, mapUserArrayToFrontend } from "../utils/fieldMapper.js";
import { sendSuccess, sendCreated, sendNoContent } from "../utils/responseHelpers.js";

/**
 * Get all users
 */
export const getAllUsers = async (req, res) => {
  try {
    // Build query based on user's role
    let where = {};

    // If user is kanwil_djpb, only show users from same kanwil
    if (req.user.role === "kanwil_djpb" && req.user.kd_kanwil) {
      where.kd_kanwil = req.user.kd_kanwil;
    }

    // If user is kppn, only show users from same kppn
    if (req.user.role === "kppn" && req.user.kd_kppn) {
      where.kd_kppn = req.user.kd_kppn;
    }

    const users = await User.findAll({
      where,
      order: [["created_at", "DESC"]],
    });

    // Convert to JSON (automatically removes passwords) and map fields to frontend format
    const userData = mapUserArrayToFrontend(users.map(user => user.toJSON()));

    return sendSuccess(res, userData);
  } catch (error) {
    throw createControllerError(error, "Failed to retrieve users");
  }
};

/**
 * Get admin and co-admin users for messaging
 */
export const getAdminUsers = async (req, res) => {
  try {
    const users = await User.findAll({
      where: {
        role: ["super_admin", "co_admin"],
        status: "active",
      },
      order: [["name", "ASC"]],
    });

    // Convert to JSON and map fields to frontend format
    const userData = users.map((user) => {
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
  } catch (error) {
    throw createControllerError(error, "Failed to retrieve admin users");
  }
};

/**
 * Get user by ID
 */
export const getUserById = async (req, res) => {
  try {
    const { id } = req.params;
    const user = await User.findByPk(id);

    if (!user) {
      throw new NotFoundError("User not found");
    }

    // Get user data without password and map fields to frontend format
    const userData = mapUserFieldsToFrontend(user.toJSON());

    return sendSuccess(res, userData);
  } catch (error) {
    throw createControllerError(error, "Failed to retrieve user");
  }
};

/**
 * Create new user
 */
export const createUser = async (req, res) => {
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
    } = req.body;

    // Validate required fields
    if (!name || !username || !email || !password || !role) {
      throw new ValidationError("Missing required fields: name, username, email, password, role");
    }

    // Enforce password policy
    const pwd = password || "";
    const { isValid, errors: pwdErrors } = validatePasswordStrength(pwd);
    if (!isValid) {
      throw new ValidationError("Password does not meet complexity requirements", {
        details: pwdErrors,
      });
    }

    // Check if username already exists
    const existingUser = await User.findOne({ where: { username } });
    if (existingUser) {
      throw new ValidationError("Username already exists", {
        field: "username",
      });
    }

    // Check if email already exists
    const existingEmail = await User.findOne({ where: { email } });
    if (existingEmail) {
      throw new ValidationError("Email already exists", {
        field: "email",
      });
    }

    // Create user data (password will be hashed by model hook)
    const userData = {
      name,
      username,
      email,
      password, // Will be hashed automatically
      role,
      status,
    };

    // Add optional fields if provided (using snake_case for database)
    if (limitKodeBA) userData.limit_kode_ba = limitKodeBA;
    if (kdkanwil) userData.kd_kanwil = kdkanwil;
    if (nmkanwil) userData.nm_kanwil = nmkanwil;
    if (kdkppn) userData.kd_kppn = kdkppn;
    if (nmkppn) userData.nm_kppn = nmkppn;

    // Create user
    const newUser = await User.create(userData);

    // Get user data without password and map fields to frontend format
    const userWithoutPassword = mapUserFieldsToFrontend(newUser.toJSON());

    logger.info(`New user created: ${username} by ${req.user.username}`);

    return sendCreated(res, userWithoutPassword, "User created successfully");
  } catch (error) {
    if (error instanceof ValidationError) {
      throw error;
    }
    throw createControllerError(error, "Failed to create user");
  }
};

/**
 * Update user
 */
export const updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;

    // Check if user exists
    const existingUser = await User.findByPk(id);
    if (!existingUser) {
      throw new NotFoundError("User not found");
    }

    // Don't allow updating certain fields
    delete updates.id;
    delete updates.created_at;
    delete updates.createdAt;

    // Map camelCase frontend fields to snake_case database fields
    const dbUpdates = mapUserFieldsToDatabase(updates);

    // If updating username, check if it's already taken
    if (dbUpdates.username && dbUpdates.username !== existingUser.username) {
      const usernameExists = await User.findOne({
        where: {
          username: dbUpdates.username,
          id: { [Op.ne]: id },
        },
      });
      if (usernameExists) {
        throw new ValidationError("Username already exists", {
          field: "username",
        });
      }
    }

    // If updating email, check if it's already taken
    if (dbUpdates.email && dbUpdates.email !== existingUser.email) {
      const emailExists = await User.findOne({
        where: {
          email: dbUpdates.email,
          id: { [Op.ne]: id },
        },
      });
      if (emailExists) {
        throw new ValidationError("Email already exists", {
          field: "email",
        });
      }
    }

    // Enforce password policy on update if password provided
    if (dbUpdates.password !== undefined) {
      const { isValid, errors: pwdErrors } = validatePasswordStrength(dbUpdates.password);
      if (!isValid) {
        throw new ValidationError("Password does not meet complexity requirements", {
          details: pwdErrors,
        });
      }
    }

    // Update user (password will be hashed by model hook if provided)
    await existingUser.update(dbUpdates);

    // Get updated user data without password
    const userWithoutPassword = mapUserFieldsToFrontend(existingUser.toJSON());

    logger.info(`User updated: ${existingUser.username} by ${req.user.username}`);

    return sendSuccess(res, userWithoutPassword, "User updated successfully");
  } catch (error) {
    if (error instanceof ValidationError || error instanceof NotFoundError) {
      throw error;
    }
    throw createControllerError(error, "Failed to update user");
  }
};

/**
 * Delete user
 */
export const deleteUser = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if user exists
    const user = await User.findByPk(id);
    if (!user) {
      throw new NotFoundError("User not found");
    }

    // Don't allow deleting super admin
    if (user.role === "super_admin" && req.user.role !== "super_admin") {
      throw new AuthorizationError("Cannot delete super admin user");
    }

    // Don't allow users to delete themselves
    if (user.id === req.user.id) {
      throw new ValidationError("Cannot delete your own account");
    }

    // Delete user (sessions will be deleted by cascade)
    await user.destroy();

    logger.info(`User deleted: ${user.username} by ${req.user.username}`);

    return sendNoContent(res);
  } catch (error) {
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
export const updateProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const updates = req.body;

    // Only allow updating certain fields for own profile
    const allowedFields = ["name", "email", "password"];

    // If user has permission, allow updating more fields
    if (req.user.role === "super_admin" || req.user.role === "co_admin") {
      allowedFields.push("limitKodeBA", "kdkanwil", "nmkanwil", "kdkppn", "nmkppn");
    }

    // Filter out non-allowed fields
    const filteredUpdates = {};
    allowedFields.forEach((field) => {
      if (updates[field] !== undefined) {
        filteredUpdates[field] = updates[field];
      }
    });

    // Map camelCase frontend fields to snake_case database fields
    const dbUpdates = mapUserFieldsToDatabase(filteredUpdates);

    // Get current user
    const user = await User.findByPk(userId);
    if (!user) {
      throw new NotFoundError("User not found");
    }

    // If updating email, check if it's already taken
    if (dbUpdates.email && dbUpdates.email !== user.email) {
      const emailExists = await User.findOne({
        where: {
          email: dbUpdates.email,
          id: { [Op.ne]: userId },
        },
      });
      if (emailExists) {
        throw new ValidationError("Email already exists", {
          field: "email",
        });
      }
    }

    // Enforce password policy on profile update if password provided
    if (dbUpdates.password !== undefined) {
      const { isValid, errors: pwdErrors } = validatePasswordStrength(dbUpdates.password);
      if (!isValid) {
        throw new ValidationError("Password does not meet complexity requirements", {
          details: pwdErrors,
        });
      }
    }

    // Update user (password will be hashed by model hook if provided)
    await user.update(dbUpdates);

    // Get updated user data without password
    const userWithoutPassword = mapUserFieldsToFrontend(user.toJSON());

    logger.info(`Profile updated: ${req.user.username}`);

    return sendSuccess(res, userWithoutPassword, "Profile updated successfully");
  } catch (error) {
    if (error instanceof ValidationError || error instanceof NotFoundError) {
      throw error;
    }
    throw createControllerError(error, "Failed to update profile");
  }
};
