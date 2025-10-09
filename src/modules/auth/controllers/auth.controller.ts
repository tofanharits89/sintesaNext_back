/**
 * Simplified Authentication Controller
 * Uses new HTTP-only cookie system with clean architecture
 * Essential auth endpoints with minimal complexity
 */

import type { Request, Response } from "express";
import logger from "../../../config/logger.js";
import { AuthenticationError, ValidationError } from "../../../utils/standardErrors.js";
import { sendSuccess, sendError } from "../../../utils/responseHelpers.js";
import { generateTokens, verifyRefreshToken, JWTError } from "../../../utils/jwt.js";
import { CookieManager } from "../../../config/cookies.js";
import { User } from "../../../models/index.js";
import { comparePassword } from "../../../utils/password.js";
import { SessionService } from "../services/session.service.js";
import crypto from "crypto";

/**
 * Login endpoint
 * Sets HTTP-only cookies with access and refresh tokens
 */
export const login = async (req: Request, res: Response) => {
  try {
    const { username, password, rememberMe } = req.body || {};

    if (!username || !password) {
      throw new ValidationError("Username and password are required");
    }

    // Find user and verify password
    const user = await User.findOne({ 
      where: { username, status: "active" } 
    });

    if (!user) {
      throw new AuthenticationError("Invalid credentials");
    }

    // Verify password - CRITICAL SECURITY FIX
    const isValidPassword = await comparePassword(password, user.password);
    if (!isValidPassword) {
      logger.warn(`Failed login attempt for user: ${username} from IP: ${req.ip}`);
      throw new AuthenticationError("Invalid credentials");
    }

    // Generate tokens
    const { accessToken, refreshToken } = await generateTokens({
      id: user.id,
      username: user.username,
      role: user.role,
    });

    // Store session in database - CRITICAL SECURITY FIX
    const tokenHash = crypto.createHash("sha256").update(accessToken.token).digest("hex");
    const refreshTokenHash = crypto.createHash("sha256").update(refreshToken.token).digest("hex");

    try {
      // Create session record in database for proper session management
      const { Session } = await import("../../../models/index.js");
      const { getSessionConfig } = await import("../../../config/sessionConfig.js");

      const roleConfig = getSessionConfig(user.role);
      const absoluteTimeout = rememberMe
        ? roleConfig.absoluteSessionTimeout * 2  // Double timeout for remember me
        : roleConfig.absoluteSessionTimeout;
      const expiresAt = new Date(Date.now() + absoluteTimeout * 1000);

      // Get client IP for session tracking
      const xffHeader = req.headers["x-forwarded-for"] as string | string[] | undefined;
      const sessionIp = Array.isArray(xffHeader)
        ? xffHeader[0]
        : typeof xffHeader === "string"
          ? xffHeader.split(",")[0].trim()
          : req.ip;

      await Session.create({
        user_id: user.id,
        token_hash: tokenHash,
        refresh_token_hash: refreshTokenHash,
        user_agent: req.headers["user-agent"] as string,
        ip_address: sessionIp || req.ip,
        expires_at: expiresAt,
        is_active: true,
        device_fingerprint: null, // Simplified - no device fingerprinting
        last_activity: new Date(),
      });

      logger.info(`Session created for user: ${user.id}, expires: ${expiresAt.toISOString()}`);
    } catch (error: any) {
      logger.error(`Failed to create session: ${error.message}`);
      throw new AuthenticationError("Login failed due to session management error");
    }

    // Set HTTP-only cookies
    CookieManager.setAuthCookies(res, accessToken.token, refreshToken.token);

    // Generate and set CSRF token
    const csrfToken = crypto.randomBytes(32).toString("hex");
    CookieManager.setCSRFToken(res, csrfToken);

    logger.info(`Login successful for user: ${username}`);

    return sendSuccess(res, {
      user: {
        id: user.id,
        username: user.username,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      csrfToken,
    }, "Login successful");
  } catch (error: any) {
    if (error instanceof ValidationError || error instanceof AuthenticationError) {
      throw error;
    }
    logger.error("Login failed:", error);
    throw new AuthenticationError("Login failed");
  }
};

/**
 * Logout endpoint
 * Clears HTTP-only cookies
 */
export const logout = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const token = (req as any).tokenHash;

    // Invalidate session in database - CRITICAL SECURITY FIX
    if (token) {
      try {
        const { Session } = await import("../../../models/index.js");

        // Deactivate session by token hash
        const deactivatedCount = await Session.update(
          { is_active: false },
          {
            where: {
              token_hash: token,
              is_active: true
            }
          }
        );

        if (deactivatedCount[0] > 0) {
          logger.info(`Session invalidated for user: ${userId}, sessions deactivated: ${deactivatedCount[0]}`);
        } else {
          logger.warn(`No active session found for token during logout: ${token.substring(0, 12)}...`);
        }
      } catch (error: any) {
        logger.error(`Failed to invalidate session: ${error.message}`);
        // Continue with logout even if session invalidation fails
      }
    }

    // Clear HTTP-only cookies
    CookieManager.clearAuthCookies(res);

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
    
    // Still clear cookies even if logout fails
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
      where: { id: payload.userId, status: "active" } 
    });

    if (!user) {
      throw new AuthenticationError("Invalid session");
    }

    // SECURITY: Validate refresh token against stored session
    try {
      const { Session } = await import("../../../models/index.js");
      const { sha256Hex } = await import("../../../utils/tokenHash.js");

      const refreshHash = sha256Hex(refreshToken);
      const validSession = await Session.findOne({
        where: {
          refresh_token_hash: refreshHash,
          user_id: user.id,
          is_active: true,
        },
      });

      if (!validSession) {
        logger.warn(`Invalid refresh token used for user ${user.id}`);
        throw new AuthenticationError("Invalid session");
      }

      // Update last activity
      await Session.update(
        { last_activity: new Date() },
        { where: { id: validSession.id } }
      );
    } catch (sessionError: any) {
      logger.error(`Session validation failed during refresh: ${sessionError.message}`);
      throw new AuthenticationError("Session validation failed");
    }

    // Generate new access token
    const { accessToken } = await generateTokens({
      id: user.id,
      username: user.username,
      role: user.role,
    });

    // Set new access token cookie
    (res as any).cookie("access_token", accessToken.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: 30 * 60 * 1000, // 30 minutes
    });

    logger.info(`Token refreshed for user: ${user.username}`);

    return sendSuccess(res, {}, "Token refreshed successfully");
  } catch (error: any) {
    if (error instanceof AuthenticationError || error instanceof JWTError) {
      throw error;
    }
    logger.error("Token refresh failed:", error);
    throw new AuthenticationError("Token refresh failed");
  }
};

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

    // Return user data wrapped in 'user' property to match login endpoint format
    return sendSuccess(res, { user: userData });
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
    const tokenHash = (req as any).tokenHash;
    
    if (!user) {
      return sendSuccess(res, { 
        valid: false, 
        user: null,
        reason: "No valid session" 
      });
    }

    // CRITICAL: Check if session is still active in database
    if (tokenHash) {
      try {
        const { Session } = await import("../../../models/index.js");
        
        const activeSession = await Session.findOne({
          where: {
            token_hash: tokenHash,
            user_id: user.id,
            is_active: true,
          },
        });

        if (!activeSession) {
          logger.warn(`Session validation failed: No active session found for user ${user.id}`);
          return sendSuccess(res, { 
            valid: false, 
            user: null,
            reason: "Session has been invalidated" 
          });
        }

        // Update last activity timestamp
        await Session.update(
          { last_activity: new Date() },
          { where: { id: activeSession.id } }
        );
      } catch (error: any) {
        logger.error(`Session check failed: ${error.message}`);
        return sendSuccess(res, { 
          valid: false, 
          user: null,
          reason: "Session validation error" 
        });
      }
    }

    // Get fresh user data from database to include all fields
    const userData = await User.findByPk(user.id, {
      attributes: { exclude: ["password"] },
    });

    if (!userData || userData.status !== "active") {
      return sendSuccess(res, { 
        valid: false, 
        user: null,
        reason: "User not found or inactive" 
      });
    }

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
      }
    });
  } catch (error: any) {
    logger.error("Session validation failed:", error);
    return sendSuccess(res, { 
      valid: false, 
      user: null,
      reason: "Validation error" 
    });
  }
};

/**
 * Get CSRF token
 * Returns new CSRF token for forms
 */
export const getCSRFToken = async (req: Request, res: Response) => {
  try {
    const csrfToken = crypto.randomBytes(32).toString("hex");
    
    // Set CSRF token in non-HTTP-only cookie
    (res as any).cookie("csrf_token", csrfToken, {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: 30 * 60 * 1000, // 30 minutes
    });

    return sendSuccess(res, { csrfToken });
  } catch (error: any) {
    logger.error("CSRF token generation failed:", error);
    throw new AuthenticationError("Failed to generate CSRF token");
  }
};