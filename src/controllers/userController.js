import { validatePasswordStrength } from "../utils/password.js";
import { User } from "../models/index.js";
import logger from "../config/logger.js";
import { Op } from "sequelize";

/**
 * Convert snake_case database fields to camelCase for frontend
 */
export const mapUserFieldsToFrontend = (userData) => {
  if (!userData) return userData;

  const mapped = { ...userData };

  // Map snake_case to camelCase
  if (mapped.kd_kanwil !== undefined) {
    mapped.kdkanwil = mapped.kd_kanwil;
    delete mapped.kd_kanwil;
  }
  if (mapped.nm_kanwil !== undefined) {
    mapped.nmkanwil = mapped.nm_kanwil;
    delete mapped.nm_kanwil;
  }
  if (mapped.kd_kppn !== undefined) {
    mapped.kdkppn = mapped.kd_kppn;
    delete mapped.kd_kppn;
  }
  if (mapped.nm_kppn !== undefined) {
    mapped.nmkppn = mapped.nm_kppn;
    delete mapped.nm_kppn;
  }
  if (mapped.limit_kode_ba !== undefined) {
    mapped.limitKodeBA = mapped.limit_kode_ba;
    delete mapped.limit_kode_ba;
  }
  if (mapped.last_login !== undefined) {
    mapped.lastLogin = mapped.last_login;
    delete mapped.last_login;
  }
  if (mapped.login_attempts !== undefined) {
    mapped.loginAttempts = mapped.login_attempts;
    delete mapped.login_attempts;
  }
  if (mapped.locked_until !== undefined) {
    mapped.lockedUntil = mapped.locked_until;
    delete mapped.locked_until;
  }
  if (mapped.created_at !== undefined) {
    mapped.createdAt = mapped.created_at;
    delete mapped.created_at;
  }
  if (mapped.updated_at !== undefined) {
    mapped.updatedAt = mapped.updated_at;
    delete mapped.updated_at;
  }

  return mapped;
};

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
    const userData = users.map((user) =>
      mapUserFieldsToFrontend(user.toJSON())
    );

    return res.status(200).json({
      success: true,
      data: userData,
    });
  } catch (error) {
    logger.error(`Get all users error: ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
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

    return res.status(200).json({
      success: true,
      data: userData,
    });
  } catch (error) {
    logger.error(`Get admin users error: ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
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
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Get user data without password and map fields to frontend format
    const userData = mapUserFieldsToFrontend(user.toJSON());

    return res.status(200).json({
      success: true,
      data: userData,
    });
  } catch (error) {
    logger.error(`Get user by ID error: ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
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
      return res.status(400).json({
        success: false,
        message: "Name, username, email, password, and role are required",
      });
    }

    // Enforce password policy
    const pwd = password || "";
    const { isValid, errors: pwdErrors } = validatePasswordStrength(pwd);
    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: "Password does not meet complexity requirements",
        errors: pwdErrors,
      });
    }

    // Check if username already exists
    const existingUser = await User.findOne({ where: { username } });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: "Username already exists",
      });
    }

    // Check if email already exists
    const existingEmail = await User.findOne({ where: { email } });
    if (existingEmail) {
      return res.status(400).json({
        success: false,
        message: "Email already exists",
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

    return res.status(201).json({
      success: true,
      message: "User created successfully",
      data: userWithoutPassword,
    });
  } catch (error) {
    logger.error(`Create user error: ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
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
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Don't allow updating certain fields
    delete updates.id;
    delete updates.created_at;
    delete updates.createdAt;

    // Map camelCase frontend fields to snake_case database fields
    const dbUpdates = { ...updates };
    if (updates.kdkanwil !== undefined) {
      dbUpdates.kd_kanwil = updates.kdkanwil;
      delete dbUpdates.kdkanwil;
    }
    if (updates.nmkanwil !== undefined) {
      dbUpdates.nm_kanwil = updates.nmkanwil;
      delete dbUpdates.nmkanwil;
    }
    if (updates.kdkppn !== undefined) {
      dbUpdates.kd_kppn = updates.kdkppn;
      delete dbUpdates.kdkppn;
    }
    if (updates.nmkppn !== undefined) {
      dbUpdates.nm_kppn = updates.nmkppn;
      delete dbUpdates.nmkppn;
    }
    if (updates.limitKodeBA !== undefined) {
      dbUpdates.limit_kode_ba = updates.limitKodeBA;
      delete dbUpdates.limitKodeBA;
    }

    // If updating username, check if it's already taken
    if (dbUpdates.username && dbUpdates.username !== existingUser.username) {
      const usernameExists = await User.findOne({
        where: {
          username: dbUpdates.username,
          id: { [Op.ne]: id },
        },
      });
      if (usernameExists) {
        return res.status(400).json({
          success: false,
          message: "Username already exists",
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
        return res.status(400).json({
          success: false,
          message: "Email already exists",
        });
      }
    }

    // Enforce password policy on update if password provided
    if (dbUpdates.password !== undefined) {
      const { isValid, errors: pwdErrors } = validatePasswordStrength(
        dbUpdates.password
      );
      if (!isValid) {
        return res.status(400).json({
          success: false,
          message: "Password does not meet complexity requirements",
          errors: pwdErrors,
        });
      }
    }

    // Update user (password will be hashed by model hook if provided)
    await existingUser.update(dbUpdates);

    // Get updated user data without password
    const userWithoutPassword = mapUserFieldsToFrontend(existingUser.toJSON());

    logger.info(
      `User updated: ${existingUser.username} by ${req.user.username}`
    );

    return res.status(200).json({
      success: true,
      message: "User updated successfully",
      data: userWithoutPassword,
    });
  } catch (error) {
    logger.error(`Update user error: ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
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
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Don't allow deleting super admin
    if (user.role === "super_admin" && req.user.role !== "super_admin") {
      return res.status(403).json({
        success: false,
        message: "Cannot delete super admin user",
      });
    }

    // Don't allow users to delete themselves
    if (user.id === req.user.id) {
      return res.status(400).json({
        success: false,
        message: "Cannot delete your own account",
      });
    }

    // Delete user (sessions will be deleted by cascade)
    await user.destroy();

    logger.info(`User deleted: ${user.username} by ${req.user.username}`);

    return res.status(200).json({
      success: true,
      message: "User deleted successfully",
    });
  } catch (error) {
    logger.error(`Delete user error: ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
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
      allowedFields.push(
        "limitKodeBA",
        "kdkanwil",
        "nmkanwil",
        "kdkppn",
        "nmkppn"
      );
    }

    // Filter out non-allowed fields
    const filteredUpdates = {};
    allowedFields.forEach((field) => {
      if (updates[field] !== undefined) {
        filteredUpdates[field] = updates[field];
      }
    });

    // Map camelCase frontend fields to snake_case database fields
    const dbUpdates = { ...filteredUpdates };
    if (filteredUpdates.kdkanwil !== undefined) {
      dbUpdates.kd_kanwil = filteredUpdates.kdkanwil;
      delete dbUpdates.kdkanwil;
    }
    if (filteredUpdates.nmkanwil !== undefined) {
      dbUpdates.nm_kanwil = filteredUpdates.nmkanwil;
      delete dbUpdates.nmkanwil;
    }
    if (filteredUpdates.kdkppn !== undefined) {
      dbUpdates.kd_kppn = filteredUpdates.kdkppn;
      delete dbUpdates.kdkppn;
    }
    if (filteredUpdates.nmkppn !== undefined) {
      dbUpdates.nm_kppn = filteredUpdates.nmkppn;
      delete dbUpdates.nmkppn;
    }
    if (filteredUpdates.limitKodeBA !== undefined) {
      dbUpdates.limit_kode_ba = filteredUpdates.limitKodeBA;
      delete dbUpdates.limitKodeBA;
    }

    // Get current user
    const user = await User.findByPk(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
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
        return res.status(400).json({
          success: false,
          message: "Email already exists",
        });
      }
    }

    // Enforce password policy on profile update if password provided
    if (dbUpdates.password !== undefined) {
      const { isValid, errors: pwdErrors } = validatePasswordStrength(
        dbUpdates.password
      );
      if (!isValid) {
        return res.status(400).json({
          success: false,
          message: "Password does not meet complexity requirements",
          errors: pwdErrors,
        });
      }
    }

    // Update user (password will be hashed by model hook if provided)
    await user.update(dbUpdates);

    // Get updated user data without password
    const userWithoutPassword = mapUserFieldsToFrontend(user.toJSON());

    logger.info(`Profile updated: ${req.user.username}`);

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      data: userWithoutPassword,
    });
  } catch (error) {
    logger.error(`Update profile error: ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};
