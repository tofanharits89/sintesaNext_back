/**
 * Login Controller
 * Handles user authentication and session creation
 */

import type { Request, Response } from "express";
import { Op } from "sequelize";
import logger from "../../../config/logger.js";
import { AuthenticationError, ValidationError } from "../../../utils/standardErrors.js";
import { sendSuccess } from "../../../utils/responseHelpers.js";
import { generateTokens } from "../../../utils/jwt.js";
import { CookieManager, COOKIE_NAMES } from "../../../config/cookies.js";
import { User } from "../../../models/index.js";
import { comparePassword } from "../../../utils/password.js";
import crypto from "crypto";
import { sessionCache } from "../services/session/config.js";
import { LoginHistoryService } from "../services/login-history.service.js";
import { SocketManager } from "../services/session/socketManager.js";
import {
  createSessionCSRFToken,
  createTokenIdentifier,
  clearSessionCSRF,
  createAnonymousIdentifier,
} from "../../../utils/csrfUnified.js";

/**
 * Login endpoint
 * Sets HTTP-only cookies with access and refresh tokens
 */
export const login = async (req: Request, res: Response) => {
  try {
    const { username, password, rememberMe, captcha, expectedCaptcha } = req.body || {};

    if (!username || !password) {
      throw new ValidationError("Username and password are required");
    }

    // Validate captcha
    if (!captcha || !expectedCaptcha) {
      throw new ValidationError("Captcha validation failed");
    }

    if (captcha !== expectedCaptcha) {
      throw new ValidationError("Captcha validation failed");
    }

    // Find user and verify password
    const user = await User.findOne({
      where: { username, status: "active" },
    });

    if (!user) {
      throw new AuthenticationError("Invalid credentials");
    }

    const isValidPassword = await comparePassword(password, user.password);
    if (!isValidPassword) {
      logger.warn(`Failed login attempt for user: ${username} from IP: ${req.ip}`);
      throw new AuthenticationError("Invalid credentials");
    }

    // Invalidate old sessions if single session is enabled
    let previousTokenHash: string | null = null;
    const singleSessionEnabled = process.env.AUTH_SINGLE_SESSION === "1";

    if (singleSessionEnabled) {
      const existing = await sessionCache.get(`user_session:${user.id}`);
      if (typeof existing === "string" && existing.length === 64) {
        previousTokenHash = existing;

        // FIX: Invalidate old token in cache
        const { cache } = await import("../../../services/cache.js");
        await cache.del(`session:token_active:${previousTokenHash}`);

        // FIX: Also invalidate old session in database (prevents session fixation)
        const { Session } = await import("../../../models/index.js");
        await Session.update(
          { is_active: false },
          {
            where: {
              token_hash: previousTokenHash,
              is_active: true,
            },
          },
        );
        logger.info(`Previous session invalidated for user: ${user.id}`);
      }
    }

    // Generate tokens
    const { accessToken, refreshToken } = await generateTokens({
      id: user.id,
      username: user.username,
      role: user.role,
    });

    // Create session record
    const tokenHash = crypto.createHash("sha256").update(accessToken.token).digest("hex");
    const refreshTokenHash = crypto.createHash("sha256").update(refreshToken.token).digest("hex");

    const { Session } = await import("../../../models/index.js");
    const { getSessionConfig } = await import("../../../config/sessionConfig.js");

    const roleConfig = getSessionConfig(user.role, rememberMe);
    const absoluteTimeout = rememberMe ? roleConfig.absoluteSessionTimeout * 2 : roleConfig.absoluteSessionTimeout;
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
      last_activity: new Date(),
    });

    // Record login history
    try {
      await LoginHistoryService.recordLogin(
        user.id,
        sessionIp || req.ip,
        req.headers["user-agent"],
      );
    } catch (error: any) {
      logger.warn(`Failed to record login history for user ${user.id}:`, error.message);
    }

    // Set session cache mappings
    // Use atomic key pattern for refresh tokens to enable check-and-delete operations
    await Promise.all([
      sessionCache.set(`user_session:${user.id}`, tokenHash, roleConfig.accessTokenTTL),
      sessionCache.set(`user_refresh:${user.id}:${refreshTokenHash}`, user.id, roleConfig.refreshTokenTTL),
      sessionCache.set(`token_active:${tokenHash}`, user.id, roleConfig.accessTokenTTL),
    ]);

    // Clear previous CSRF tokens
    const anonymousCsrfId = req.cookies?.[COOKIE_NAMES.CSRF_SESSION];
    if (typeof anonymousCsrfId === "string" && anonymousCsrfId.length > 0) {
      await clearSessionCSRF(createAnonymousIdentifier(anonymousCsrfId));
    }

    // Set new CSRF token
    const csrfIdentifier = createTokenIdentifier(tokenHash);
    const csrfToken = await createSessionCSRFToken(csrfIdentifier);

    // Set HTTP-only cookies
    CookieManager.setAuthCookies(res, accessToken.token, refreshToken.token);
    CookieManager.setCSRFToken(res, csrfToken);
    CookieManager.clearCSRFSession(res);

    // Disconnect existing sockets if single session
    if (singleSessionEnabled) {
      try {
        await SocketManager.disconnectUserSockets(user.id, "LOGGED_IN_ELSEWHERE");
      } catch (sockErr: any) {
        logger.warn(`Socket disconnect failed for user ${user.id}: ${sockErr.message}`);
      }
    }

    logger.info(`Login successful for user ID: ${user.id}`);

    const userResponse = {
      id: user.id,
      username: user.username,
      name: user.name || user.username,
      email: user.email || `${user.username}@example.com`,
      role: user.role,
      limitKodeBA: user.limit_kode_ba,
      kdkanwil: user.kd_kanwil,
      kdkppn: user.kd_kppn,
      nmkanwil: user.nm_kanwil,
      nmkppn: user.nm_kppn,
      status: user.status,
      createdAt: (user as any).createdAt || (user as any).created_at,
    };

    return sendSuccess(
      res,
      {
        user: userResponse,
        csrfToken,
      },
      "Login successful",
    );
  } catch (error: any) {
    if (error instanceof ValidationError || error instanceof AuthenticationError) {
      throw error;
    }
    logger.error("Login failed:", error);
    throw new AuthenticationError("Login failed");
  }
};