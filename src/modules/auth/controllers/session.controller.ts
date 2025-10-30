/**
 * Session Controller (single session cookie)
 * Unified endpoint for session validation and user data retrieval
 */

import type { Request, Response } from "express";
import logger from "../../../config/logger.js";
import { AuthenticationError } from "../../../utils/standardErrors.js";
import { sendSuccess } from "../../../utils/responseHelpers.js";
import { CookieManager, COOKIE_NAMES } from "../../../config/cookies.js";
import { clearSessionCSRF } from "../../../utils/csrfUnified.js";
import { destroySessionBySid, getSessionBySid } from "../../../services/sessionStore.js";
import { SessionTimeoutManager, getSessionConfig } from "../../../config/sessionConfig.js";
import { User } from "../../../models/index.js";
import crypto from "crypto";

/**
 * Get current session and user data
 * Returns both session validation status and user information in one call
 *
 * This endpoint replaces both:
 * - GET /auth/validate (session validation)
 * - GET /auth/me (user profile)
 */
export const getSession = async (req: Request, res: Response) => {
  try {
    const sid = req.cookies?.[COOKIE_NAMES.SID];

    if (!sid) {
      CookieManager.clearAuthCookies(res);
      return sendSuccess(res, {
        valid: false,
        authenticated: false,
        user: null,
        reason: "No session cookie",
      });
    }

    const session = await getSessionBySid(String(sid));

    if (!session) {
      CookieManager.clearAuthCookies(res);
      return sendSuccess(res, {
        valid: false,
        authenticated: false,
        user: null,
        reason: "Session not found",
      });
    }

    // Check if session has exceeded absolute timeout
    const sessionCreatedAt = new Date(session.createdAt);
    const sessionConfig = getSessionConfig(session.role, session.rememberMe);

    if (SessionTimeoutManager.hasExceededAbsoluteTimeout(sessionCreatedAt, sessionConfig)) {
      CookieManager.clearAuthCookies(res);
      return sendSuccess(res, {
        valid: false,
        authenticated: false,
        user: null,
        reason: "Session absolute timeout exceeded",
      });
    }

    // Check if session is inactive
    const lastActivityAt = new Date(session.lastActivity);
    if (SessionTimeoutManager.isSessionInactive(lastActivityAt, sessionConfig)) {
      CookieManager.clearAuthCookies(res);
      return sendSuccess(res, {
        valid: false,
        authenticated: false,
        user: null,
        reason: "Session inactive timeout exceeded",
      });
    }

    // Get user data
    const userData = await User.findByPk(session.userId, {
      attributes: { exclude: ["password"] },
    });

    if (!userData || userData.status !== "active") {
      CookieManager.clearAuthCookies(res);
      return sendSuccess(res, {
        valid: false,
        authenticated: false,
        user: null,
        reason: "User not found or inactive",
      });
    }

    // Build user response object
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
      createdAt: userData.createdAt,
    };

    // Build session response
    const sessionResponse = {
      valid: true,
      authenticated: true,
      expiresAt: session.absoluteExpiresAt,
      lastActivity: session.lastActivity,
      sessionTimeout: sessionConfig.sessionTimeout,
      absoluteTimeout: sessionConfig.absoluteTimeout,
    };

    return sendSuccess(res, {
      ...sessionResponse,
      user: userResponse,
    });
  } catch (error: any) {
    logger.error("Get session failed:", error);
    return sendSuccess(res, {
      valid: false,
      authenticated: false,
      user: null,
      reason: "Server error",
    });
  }
};

/**
 * Validate session only (no user data)
 * Simplified endpoint for middleware and quick checks
 */
export const validateSession = async (req: Request, res: Response) => {
  try {
    const sid = req.cookies?.[COOKIE_NAMES.SID];

    if (!sid) {
      CookieManager.clearAuthCookies(res);
      return sendSuccess(res, { valid: false, reason: "No session" });
    }

    const session = await getSessionBySid(String(sid));

    if (!session) {
      CookieManager.clearAuthCookies(res);
      return sendSuccess(res, { valid: false, reason: "Session not found" });
    }

    const sessionCreatedAt = new Date(session.createdAt);
    const sessionConfig = getSessionConfig(session.role, session.rememberMe);

    if (SessionTimeoutManager.hasExceededAbsoluteTimeout(sessionCreatedAt, sessionConfig)) {
      CookieManager.clearAuthCookies(res);
      return sendSuccess(res, { valid: false, reason: "Session absolute timeout exceeded" });
    }

    const lastActivityAt = new Date(session.lastActivity);
    if (SessionTimeoutManager.isSessionInactive(lastActivityAt, sessionConfig)) {
      CookieManager.clearAuthCookies(res);
      return sendSuccess(res, { valid: false, reason: "Session inactive timeout exceeded" });
    }

    return sendSuccess(res, { valid: true });
  } catch (error: any) {
    logger.error("Session validation failed:", error);
    return sendSuccess(res, { valid: false, reason: "Validation error" });
  }
};

/**
 * Logout endpoint
 * Clears HTTP-only cookies and invalidates session
 */
export const logout = async (req: Request, res: Response) => {
  try {
    const sid = req.cookies?.[COOKIE_NAMES.SID];
    if (sid) {
      try {
        await destroySessionBySid(String(sid));
        const sidHash = crypto.createHash('sha256').update(String(sid)).digest('hex');
        await clearSessionCSRF({ key: `sid:${sidHash}`, type: 'sid', value: sidHash });
      } catch (e) {
        logger.warn(`Logout cleanup failed: ${(e as Error).message}`);
      }
    }

    CookieManager.clearAuthCookies(res);

    (res as any).set({
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
      Pragma: "no-cache",
      Expires: "0",
    });

    logger.info(`Logout successful`);
    return sendSuccess(res, {}, "Logout successful");
  } catch (error: any) {
    logger.error("Logout failed:", error);
    CookieManager.clearAuthCookies(res);
    return sendSuccess(res, {}, "Logout completed");
  }
};

// Refresh endpoint removed in single-session model
