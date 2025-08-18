import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
} from "../utils/jwt.js";
import { comparePassword } from "../utils/password.js";
import { User, Session } from "../models/index.js";
import logger from "../config/logger.js";
import { Op } from "sequelize";
import { getSocketInstance } from "../socket/socketHandlers.js";
import { LoginHistoryService } from "../services/loginHistoryService.js";

// Map DB snake_case fields to frontend camelCase fields
const mapUserFieldsToFrontend = (user) => {
  if (!user || typeof user !== "object") return user;
  const mapped = { ...user };
  if (Object.prototype.hasOwnProperty.call(mapped, "kd_kanwil")) {
    mapped.kdkanwil = mapped.kd_kanwil;
    delete mapped.kd_kanwil;
  }
  if (Object.prototype.hasOwnProperty.call(mapped, "nm_kanwil")) {
    mapped.nmkanwil = mapped.nm_kanwil;
    delete mapped.nm_kanwil;
  }
  if (Object.prototype.hasOwnProperty.call(mapped, "kd_kppn")) {
    mapped.kdkppn = mapped.kd_kppn;
    delete mapped.kd_kppn;
  }
  if (Object.prototype.hasOwnProperty.call(mapped, "nm_kppn")) {
    mapped.nmkppn = mapped.nm_kppn;
    delete mapped.nm_kppn;
  }
  return mapped;
};

/**
 * Login endpoint
 */
export const login = async (req, res) => {
  try {
    const { username, password, captcha, expectedCaptcha } = req.body;

    // Validate input
    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: "Username and password are required",
      });
    }

    // Validate captcha if provided
    if (expectedCaptcha && captcha !== expectedCaptcha) {
      return res.status(400).json({
        success: false,
        message: "Invalid captcha",
      });
    }

    // Find user by username
    const user = await User.findOne({
      where: { username },
    });

    if (!user) {
      logger.warn(`Login attempt failed: User not found - ${username}`);
      return res.status(401).json({
        success: false,
        message: "Invalid username or password",
      });
    }

    // Check if user is active
    if (user.status !== "active") {
      logger.warn(`Login attempt failed: User disabled - ${username}`);
      return res.status(401).json({
        success: false,
        message: "Your account has been disabled",
      });
    }

    // Verify password
    const isPasswordValid = await comparePassword(password, user.password);

    if (!isPasswordValid) {
      logger.warn(`Login attempt failed: Invalid password - ${username}`);
      return res.status(401).json({
        success: false,
        message: "Invalid username or password",
      });
    }

    // Update last login
    await user.update({
      last_login: new Date(),
      login_attempts: 0,
    });

    // Record login history
    try {
      // Prefer X-Forwarded-For chain when behind a proxy
      const xff = req.headers["x-forwarded-for"];
      const clientIp = Array.isArray(xff)
        ? xff[0]
        : typeof xff === "string"
        ? xff.split(",")[0].trim()
        : req.ip;
      await LoginHistoryService.recordLogin(
        user.id,
        clientIp || req.ip,
        req.headers["user-agent"]
      );
      logger.info(`Login history recorded for user: ${username}`);
    } catch (historyError) {
      logger.error(
        `Failed to record login history for user ${username}: ${historyError.message}`
      );
      // Don't fail the login if history recording fails
    }

    // Generate tokens
    const tokenPayload = {
      userId: user.id,
      username: user.username,
      role: user.role,
    };

    const accessToken = generateAccessToken(tokenPayload);
    const refreshToken = generateRefreshToken(tokenPayload);

    // Create session
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 8); // 8 hours expiry

    const xffHeader = req.headers["x-forwarded-for"];
    const sessionIp = Array.isArray(xffHeader)
      ? xffHeader[0]
      : typeof xffHeader === "string"
      ? xffHeader.split(",")[0].trim()
      : req.ip;
    const session = await Session.create({
      user_id: user.id,
      token: accessToken,
      refresh_token: refreshToken,
      user_agent: req.headers["user-agent"],
      ip_address: sessionIp || req.ip,
      expires_at: expiresAt,
      is_active: true,
    });

    // Get user data without password and map fields for frontend
    const userData = mapUserFieldsToFrontend(user.toJSON());

    logger.info(`User logged in successfully: ${username}`);

    // Emit login event to socket for admin notifications
    const io = getSocketInstance();
    if (io) {
      io.to("role:super_admin")
        .to("role:co_admin")
        .emit("user:login", {
          user: {
            id: user.id,
            name: user.name,
            username: user.username,
            role: user.role,
          },
          loginTime: new Date().toISOString(),
          timestamp: new Date().toISOString(),
        });
      logger.info(`Login notification sent to admins for user: ${username}`);
    }

    // Set HTTP-only cookies for socket authentication
    const isProduction = process.env.NODE_ENV === "production";
    const cookieOptions = {
      httpOnly: true,
      secure: isProduction, // Only use secure cookies in production (HTTPS)
      sameSite: isProduction ? "strict" : "lax", // Strict in production, lax in development
      maxAge: 8 * 60 * 60 * 1000, // 8 hours in milliseconds
      path: "/",
    };

    const refreshCookieOptions = {
      ...cookieOptions,
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days for refresh token
    };

    // Set httpOnly cookies for actual authentication (secure)
    res.cookie("accessToken", accessToken, cookieOptions);
    res.cookie("access_token", accessToken, cookieOptions);
    res.cookie("authToken", accessToken, cookieOptions);
    res.cookie("auth_token", accessToken, cookieOptions);
    res.cookie("token", accessToken, cookieOptions);

    res.cookie("refreshToken", refreshToken, refreshCookieOptions);
    res.cookie("refresh_token", refreshToken, refreshCookieOptions);

    // Set a non-httpOnly cookie for frontend authentication state checking
    // This contains minimal info and is readable by JavaScript
    const authStateCookieOptions = {
      httpOnly: false, // Allow JavaScript access for auth state checking
      secure: isProduction,
      sameSite: isProduction ? "strict" : "lax",
      maxAge: 8 * 60 * 60 * 1000, // Same expiry as access token
      path: "/",
    };

    // Create a minimal auth state token (just for checking if user is authenticated)
    const authStatePayload = {
      userId: user.id,
      username: user.username,
      role: user.role,
    };

    const authStateToken = generateAccessToken(authStatePayload);
    res.cookie("authState", authStateToken, authStateCookieOptions);

    logger.info(`Cookies set for user: ${username} (secure: ${isProduction})`);

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        user: userData,
        accessToken,
        refreshToken,
        sessionId: session.id,
      },
    });
  } catch (error) {
    logger.error(`Login error: ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

/**
 * Logout endpoint
 */
export const logout = async (req, res) => {
  try {
    const { refreshToken, sessionId } = req.body;

    // Delete session if provided
    if (sessionId) {
      await Session.update({ is_active: false }, { where: { id: sessionId } });
    }

    // If user is authenticated, delete all their sessions
    if (req.user) {
      await Session.update(
        { is_active: false },
        { where: { user_id: req.user.id } }
      );
      logger.info(`User logged out: ${req.user.username}`);
    }

    // Clear all authentication cookies
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
      path: "/",
    };

    const authStateCookieOptions = {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
      path: "/",
    };

    // Clear httpOnly cookies with all naming conventions
    res.clearCookie("accessToken", cookieOptions);
    res.clearCookie("access_token", cookieOptions);
    res.clearCookie("authToken", cookieOptions);
    res.clearCookie("auth_token", cookieOptions);
    res.clearCookie("token", cookieOptions);
    res.clearCookie("refreshToken", cookieOptions);
    res.clearCookie("refresh_token", cookieOptions);

    // Clear the auth state cookie (non-httpOnly)
    res.clearCookie("authState", authStateCookieOptions);

    logger.info("Authentication cookies cleared");

    return res.status(200).json({
      success: true,
      message: "Logout successful",
    });
  } catch (error) {
    logger.error(`Logout error: ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

/**
 * Refresh token endpoint
 */
export const refreshToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        message: "Refresh token is required",
      });
    }

    // Verify refresh token
    let decoded;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch (error) {
      logger.warn(`Invalid refresh token attempt`);
      return res.status(401).json({
        success: false,
        message: "Invalid or expired refresh token",
      });
    }

    // Check if refresh token exists in database
    const session = await Session.findOne({
      where: {
        refresh_token: refreshToken,
        is_active: true,
      },
    });

    if (!session) {
      logger.warn(`Refresh token not found in database`);
      return res.status(401).json({
        success: false,
        message: "Invalid refresh token",
      });
    }

    // Get user
    const user = await User.findByPk(decoded.userId);
    if (!user || user.status !== "active") {
      return res.status(401).json({
        success: false,
        message: "User not found or disabled",
      });
    }

    // Generate new access token
    const tokenPayload = {
      userId: user.id,
      username: user.username,
      role: user.role,
    };

    const newAccessToken = generateAccessToken(tokenPayload);

    // Optionally generate new refresh token (token rotation)
    const newRefreshToken = generateRefreshToken(tokenPayload);

    // Update session with new tokens
    await session.update({
      token: newAccessToken,
      refresh_token: newRefreshToken,
      last_activity: new Date(),
    });

    logger.info(`Token refreshed for user: ${user.username}`);

    return res.status(200).json({
      success: true,
      message: "Token refreshed successfully",
      data: {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
      },
    });
  } catch (error) {
    logger.error(`Refresh token error: ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

/**
 * Get current user info
 */
export const getMe = async (req, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Not authenticated",
      });
    }

    // Get fresh user data from database
    const user = await User.findByPk(req.user.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Get user data without password and map fields for frontend
    const userData = mapUserFieldsToFrontend(user.toJSON());

    return res.status(200).json({
      success: true,
      data: userData,
    });
  } catch (error) {
    logger.error(`Get me error: ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

/**
 * Verify token endpoint (for frontend to check if token is valid)
 */
export const verifyToken = async (req, res) => {
  try {
    // If we reach here, the token is valid (middleware already verified it)
    return res.status(200).json({
      success: true,
      message: "Token is valid",
      data: {
        user: req.user,
      },
    });
  } catch (error) {
    logger.error(`Verify token error: ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};
