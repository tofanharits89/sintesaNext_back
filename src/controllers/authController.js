import { SessionService } from "../services/sessionService.js";
import { generateAccessToken, generateRefreshToken, verifyRefreshToken } from "../utils/jwt.js";
import { validationResult } from "express-validator";
import { Op } from "sequelize";
import bcrypt from "bcryptjs";
import logger from "../config/logger.js";
import crypto from "crypto";
import { User, Session } from "../models/index.js";
import { ValidationError, AuthenticationError, NotFoundError, RateLimitError, DatabaseError } from "../utils/standardErrors.js";
import { LoginHistoryService } from "../services/loginHistoryService.ts";
import { getSocketInstance } from "../socket/socketHandlers.js";
import { comparePassword } from "../utils/password.ts";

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
      throw new ValidationError("Username and password are required", {
        field: !username ? "username" : "password",
      });
    }

    // Validate captcha if provided
    if (expectedCaptcha && captcha !== expectedCaptcha) {
      throw new ValidationError("Invalid captcha", {
        field: "captcha",
      });
    }

    // Find user by username
    const user = await User.findOne({
      where: { username },
    });

    if (!user) {
      logger.warn(`Login attempt failed: User not found - ${username}`);
      throw new AuthenticationError("Invalid username or password");
    }

    // Check if user is active
    if (user.status !== "active") {
      logger.warn(`Login attempt failed: User disabled - ${username}`);
      throw new AuthenticationError("Your account has been disabled");
    }
    // Check for account lockout
    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      const retryAfterMs = new Date(user.locked_until).getTime() - Date.now();
      logger.warn(`Login attempt blocked: Account locked - ${username}`);
      throw new RateLimitError("Too many failed attempts. Please try again later.", {
        retryAfter: Math.ceil(retryAfterMs / 1000),
      });
    }

    // Verify password
    const isPasswordValid = await comparePassword(password, user.password);

    if (!isPasswordValid) {
      // Increment login attempts and apply backoff/lockout
      const attempts = (user.login_attempts || 0) + 1;
      let updates = { login_attempts: attempts };

      // Exponential backoff after threshold using centralized config
      const {
        LOCKOUT_START_ATTEMPTS,
        LOCKOUT_BASE_MINUTES,
        LOCKOUT_MULTIPLIER,
        LOCKOUT_MAX_MINUTES,
      } = await import("../config/auth.js");

      let backoffMinutes = 0;
      // Apply lockout only after exceeding the start threshold (not on reaching it)
      if (attempts > LOCKOUT_START_ATTEMPTS) {
        const exponent = Math.max(0, attempts - LOCKOUT_START_ATTEMPTS);
        backoffMinutes = Math.min(
          LOCKOUT_MAX_MINUTES,
          LOCKOUT_BASE_MINUTES * Math.pow(LOCKOUT_MULTIPLIER, exponent),
        );
        const lockedUntil = new Date(Date.now() + backoffMinutes * 60 * 1000);
        updates.locked_until = lockedUntil;
      }

      await user.update(updates);

      logger.warn(`Login attempt failed: Invalid password - ${username} (attempts=${attempts})`);

      // If lockout was applied on this attempt, signal rate limit (429) immediately with retryAfter
      if (updates.locked_until) {
        const retryAfter = Math.ceil((updates.locked_until.getTime() - Date.now()) / 1000);
        throw new RateLimitError("Too many failed attempts. Please try again later.", {
          retryAfter,
        });
      }

      throw new AuthenticationError("Invalid username or password");
    }

    // Update last login and reset attempts/lockout
    await user.update({
      last_login: new Date(),
      login_attempts: 0,
      locked_until: null,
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
      await LoginHistoryService.recordLogin(user.id, clientIp || req.ip, req.headers["user-agent"]);
      logger.info(`Login history recorded for user: ${username}`);
    } catch (historyError) {
      logger.error(`Failed to record login history for user ${username}: ${historyError.message}`);
      // Don't fail the login if history recording fails
    }

    // Compute device fingerprint (IP + User-Agent)
    const xffHeaderLogin = req.headers["x-forwarded-for"];
    const fpIp = Array.isArray(xffHeaderLogin)
      ? xffHeaderLogin[0]
      : typeof xffHeaderLogin === "string"
        ? xffHeaderLogin.split(",")[0].trim()
        : req.ip;
    const fpUa = req.headers["user-agent"] || "";
    const fingerprint = crypto
      .createHash("sha256")
      .update(`${fpIp}|${fpUa}`)
      .digest("hex")
      .slice(0, 32);

    // Generate tokens
    const tokenPayload = {
      id: user.id,
      userId: user.id,
      username: user.username,
      role: user.role,
      fingerprint,
    };

    const accessTokenResult = await generateAccessToken(tokenPayload);
    const refreshTokenResult = await generateRefreshToken(tokenPayload);

    const accessToken = accessTokenResult.token;
    const refreshToken = refreshTokenResult.token;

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
      // Stop writing raw token fields; store only hashes
      token_hash: crypto.createHash("sha256").update(accessToken).digest("hex"),
      refresh_token_hash: crypto.createHash("sha256").update(refreshToken).digest("hex"),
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

    // Set simplified cookies - only accessToken and refreshToken
    const isProduction = process.env.NODE_ENV === "production";
    const accessCookieOptions = {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? "strict" : "lax",
      maxAge: 8 * 60 * 60 * 1000, // 8 hours
      path: "/",
    };

    const refreshCookieOptions = {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? "strict" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      path: "/",
    };

    // Set only the essential cookies
    res.cookie("accessToken", accessToken, accessCookieOptions);
    res.cookie("refreshToken", refreshToken, refreshCookieOptions);

    logger.info(`Cookies set for user: ${username} (secure: ${isProduction})`);

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        user: userData,
        sessionId: session.id,
      },
    });
  } catch (error) {
    // Re-throw standardized errors
    if (
      error instanceof ValidationError ||
      error instanceof AuthenticationError ||
      error instanceof RateLimitError
    ) {
      throw error;
    }

    logger.error(`Login error: ${error.message}`);
    throw createControllerError(error, "Login failed");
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
      await SessionService.deactivateSession(sessionId);
    }

    // If user is authenticated, delete all their sessions
    if (req.user) {
      await Session.update({ is_active: false }, { where: { user_id: req.user.id } });
      // Clear cache for user sessions
      SessionService.clearCache();
      // Proactively disconnect sockets for this user
      try {
        await SessionService.disconnectUserSockets(req.user.id, "USER_LOGOUT");
      } catch (e) {
        logger.warn(`Failed to disconnect sockets on logout for user ${req.user.id}: ${e.message}`);
      }
      logger.info(`User logged out: ${req.user.username}`);
    }

    // Clear authentication cookies
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
      path: "/",
    };

    // Clear only the essential cookies
    res.clearCookie("accessToken", cookieOptions);
    res.clearCookie("refreshToken", cookieOptions);

    // Clear legacy cookies for backward compatibility (temporary)
    res.clearCookie("access_token", cookieOptions);
    res.clearCookie("authToken", cookieOptions);
    res.clearCookie("auth_token", cookieOptions);
    res.clearCookie("token", cookieOptions);
    res.clearCookie("refresh_token", cookieOptions);
    res.clearCookie("authState", { ...cookieOptions, httpOnly: false });

    logger.info("Authentication cookies cleared");

    return res.status(200).json({
      success: true,
      message: "Logout successful",
    });
  } catch (error) {
    logger.error(`Logout error: ${error.message}`);
    throw createControllerError(error, "Logout failed");
  }
};

/**
 * Refresh token endpoint
 */
export const refreshToken = async (req, res) => {
  try {
    // Accept refresh token from request body (new clients)
    // or fall back to httpOnly cookies (frontend auto-refresh flow)
    const bodyToken = req?.body?.refreshToken;
    const cookieToken = req?.cookies?.refreshToken || req?.cookies?.refresh_token;
    const refreshToken = bodyToken || cookieToken;

    if (!refreshToken) {
      throw new ValidationError("Refresh token is required", {
        field: "refreshToken",
      });
    }

    // Verify refresh token
    let decoded;
    try {
      decoded = await verifyRefreshToken(refreshToken);
    } catch (error) {
      logger.warn(`Invalid refresh token attempt`);
      throw new AuthenticationError("Invalid or expired refresh token");
    }

    // Validate fingerprint (bind refresh token to device)
    try {
      const xffHeader = req.headers["x-forwarded-for"];
      const fpIp = Array.isArray(xffHeader)
        ? xffHeader[0]
        : typeof xffHeader === "string"
          ? xffHeader.split(",")[0].trim()
          : req.ip;
      const fpUa = req.headers["user-agent"] || "";
      const currentFp = crypto
        .createHash("sha256")
        .update(`${fpIp}|${fpUa}`)
        .digest("hex")
        .slice(0, 32);

      const tokenFp = decoded?.payload?.fpr;
      if (tokenFp && tokenFp !== currentFp) {
        logger.warn("Refresh token fingerprint mismatch");
        throw new AuthenticationError("Invalid device fingerprint");
      }
    } catch (e) {
      // If fingerprint computation fails, continue without blocking
      logger.warn(`Fingerprint validation skipped: ${e.message}`);
    }

    // Check if refresh token exists in database using cached service
    const session = await SessionService.getSessionByRefreshToken(refreshToken);

    if (!session) {
      logger.warn(`Refresh token not found in database`);
      throw new AuthenticationError("Invalid refresh token");
    }

    // Get user
    const user = await User.findByPk(decoded.userId);
    if (!user || user.status !== "active") {
      throw new AuthenticationError("User not found or disabled");
    }

    // Generate new tokens with original device fingerprint if present
    const tokenPayload = {
      id: user.id,
      userId: user.id,
      username: user.username,
      role: user.role,
      fingerprint: decoded?.payload?.fpr,
    };

    const newAccessTokenResult = await generateAccessToken(tokenPayload);
    const newRefreshTokenResult = await generateRefreshToken(tokenPayload);

    const newAccessToken = newAccessTokenResult.token;
    const newRefreshToken = newRefreshTokenResult.token;

    // Update session with new tokens using service and extend expiry (8 hours)
    await SessionService.updateSession(session.id, {
      // Stop writing raw token fields; store only hashes going forward
      token_hash: crypto.createHash("sha256").update(newAccessToken).digest("hex"),
      refresh_token_hash: crypto.createHash("sha256").update(newRefreshToken).digest("hex"),
      last_activity: new Date(),
      expires_at: new Date(Date.now() + 8 * 60 * 60 * 1000),
    });

    // Set new tokens as cookies for seamless frontend experience
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
      path: "/",
      maxAge: 24 * 60 * 60 * 1000, // 24 hours for access token
    };

    const refreshCookieOptions = {
      ...cookieOptions,
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days for refresh token
    };

    res.cookie("accessToken", newAccessToken, cookieOptions);
    res.cookie("refreshToken", newRefreshToken, refreshCookieOptions);

    logger.info(`Token refreshed for user: ${user.username}`);

    return res.status(200).json({
      success: true,
      message: "Token refreshed successfully",
      data: {
        // Tokens are intentionally not returned in JSON when using httpOnly cookies
      },
    });
  } catch (error) {
    // Re-throw standardized errors
    if (error instanceof ValidationError || error instanceof AuthenticationError) {
      throw error;
    }

    logger.error(`Refresh token error: ${error.message}`);
    throw createControllerError(error, "Token refresh failed");
  }
};

/**
 * Get current user info
 */
export const getMe = async (req, res) => {
  try {
    if (!req.user) {
      throw new AuthenticationError("Not authenticated");
    }

    // Get fresh user data from database
    const user = await User.findByPk(req.user.id);

    if (!user) {
      throw new NotFoundError("User not found");
    }

    // Get user data without password and map fields for frontend
    const userData = mapUserFieldsToFrontend(user.toJSON());

    return res.status(200).json({
      success: true,
      data: userData,
    });
  } catch (error) {
    // Re-throw standardized errors
    if (error instanceof AuthenticationError || error instanceof NotFoundError) {
      throw error;
    }

    logger.error(`Get me error: ${error.message}`);
    throw createControllerError(error, "Failed to get user information");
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
    throw error;
  }
};

/**
 * Fast auth verification with 30-second cache
 * Optimized for frequent auth checks with minimal database load
 */
export const verifyAuthFast = async (req, res) => {
  try {
    const { extractHttpToken } = await import("../utils/tokenExtractor.js");
    
    const extracted = extractHttpToken(req);
    const token = extracted.token;
    
    if (!token) {
      return res.status(200).json({ 
        success: false, 
        message: "No token provided" 
      });
    }

    // Use fast verification with cache
    const authResult = await SessionService.verifyAuthToken(token);
    
    if (!authResult.valid) {
      return res.status(200).json({ 
        success: false, 
        message: "Invalid or expired token" 
      });
    }

    return res.status(200).json({
      success: true,
      message: "Token is valid",
      data: {
        userId: authResult.userId,
        role: authResult.role,
      },
    });
  } catch (error) {
    logger.error(`Fast auth verification error: ${error.message}`);
    return res.status(200).json({ 
      success: false, 
      message: "Verification failed" 
    });
  }
};

/**
 * Lightweight session validation (no DB session lookup)
 * Used by Next.js middleware for quick redirects based on JWT only
 */
export const validateSessionLight = async (req, res) => {
  try {
    const { extractHttpToken } = await import("../utils/tokenExtractor.js");
    const { verifyAccessToken } = await import("../utils/jwt.js");

    const extracted = extractHttpToken(req);
    const token = extracted.token;
    if (!token) {
      return res.status(200).json({ success: false });
    }

    try {
      const validation = await verifyAccessToken(token);
      const payload = validation?.payload || null;
      if (!payload) {
        return res.status(200).json({ success: false });
      }
      return res.status(200).json({ success: true, data: { userId: payload.userId } });
    } catch {
      return res.status(200).json({ success: false });
    }
  } catch (error) {
    return res.status(200).json({ success: false });
  }
};
