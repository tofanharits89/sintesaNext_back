/**
 * Session Controller (single session cookie)
 * Unified endpoint for session validation and user data retrieval
 */

import type { Request, Response } from "express";
import logger from "../../../config/logger.js";
import { AuthenticationError } from "../../../utils/standardErrors.js";
import { sendSuccess } from "../../../utils/responseHelpers.js";
import { CookieManager, COOKIE_NAMES } from "../../../config/cookies.js";
import { invalidateCSRFBySessionId } from "../../../utils/csrfSimple.js";
import { destroySessionBySid, getSessionBySid, touchSession, getSessionTTLs } from "../../../services/infrastructure/session/sessionStore.js";
import { SessionTimeoutManager, getSessionConfig, getSessionCookieMaxAge } from "../../../config/sessionConfig.js";
import { User } from "../../../models/index.js";
import { createUserResponse } from "../../../utils/authResponses.js";
import { createUserContext } from "../../../utils/userContext.js";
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
        reason: "User account is not active",
      });
    }

    // Use standardized user response format
    const userResponse = createUserResponse(userData);

    // Build session response
    const sessionResponse = {
      valid: true,
      authenticated: true,
      expiresAt: session.absoluteExpiresAt,
      lastActivity: session.lastActivity,
      sessionTimeout: sessionConfig.sessionTimeout,
      absoluteTimeout: sessionConfig.absoluteTimeout,
      rememberMe: Boolean(session.rememberMe),
    };

    // Light-touch slide: only write when idle >5 minutes to reduce churn from polling
    const shouldSlide =
      typeof session.lastActivity === "number"
        ? Date.now() - session.lastActivity >= 5 * 60 * 1000
        : Date.now() - new Date(session.lastActivity as any).getTime() >= 5 * 60 * 1000;
    if (shouldSlide) {
      try {
        await touchSession(String(sid), userData.role);
        logger.debug(`[SESSION] Activity updated successfully: ${sid}`);
      } catch (error: any) {
        // Log but don't fail - session is still valid in DB
        logger.error("[SESSION] Failed to update session activity", {
          sid,
          userId: userData.id,
          error: error?.message,
        });
      }
    }

    // CRITICAL FIX: Set cookie Max-Age to match ABSOLUTE timeout
    // This ensures the browser cookie expiration aligns with the maximum session lifetime
    try {
      const cookieMaxAgeSeconds = getSessionCookieMaxAge(sessionConfig);
      CookieManager.setSessionCookie(res, String(sid), cookieMaxAgeSeconds);
      logger.debug(`[SESSION] Session cookie refreshed with absolute timeout`, {
        sid,
        cookieMaxAgeHours: cookieMaxAgeSeconds / 3600,
        absoluteTimeoutHours: sessionConfig.absoluteTimeout / 3600000,
      });
    } catch (e) {
      logger.warn("[SESSION] Failed to slide session cookie", { error: (e as any)?.message });
    }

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

    // CRITICAL FIX: Update lastActivity with throttle to reduce churn
    const user = await User.findByPk(session.userId);
    const shouldSlide =
      typeof session.lastActivity === "number"
        ? Date.now() - session.lastActivity >= 5 * 60 * 1000
        : Date.now() - new Date(session.lastActivity as any).getTime() >= 5 * 60 * 1000;
    if (user && shouldSlide) {
      try {
        await touchSession(String(sid), user.role);
        logger.debug(`[SESSION] Session validated and activity updated: ${sid}`);
      } catch (error: any) {
        // Log but don't fail validation
        logger.error("[SESSION] Failed to update session during validation", {
          sid,
          userId: user.id,
          error: error?.message,
        });
      }
    }

    return sendSuccess(res, { valid: true });
  } catch (error: any) {
    logger.error("Session validation failed:", error);
    return sendSuccess(res, { valid: false, reason: "Validation error" });
  }
};

/**
 * Logout endpoint
 * FIX #5: Unified logout handler - consolidate all logout paths
 * Ensures complete cleanup: session, CSRF, cookies, cache
 */
export const logout = async (req: Request, res: Response) => {
  try {
    const sid = req.cookies?.[COOKIE_NAMES.SID];
    const userId = (req as any).user?.id;

    if (sid) {
      try {
        // Destroy session from database (source of truth)
        await destroySessionBySid(String(sid));
        logger.debug(`[LOGOUT] Session destroyed: ${sid}`);

        // Invalidate CSRF tokens for this session
        const rawSid = String(sid);
        await invalidateCSRFBySessionId(rawSid);
        logger.debug(`[LOGOUT] CSRF tokens invalidated: ${sid}`);
      } catch (e) {
        logger.warn(`[LOGOUT] Cleanup error: ${(e as Error).message}`);
        // Continue with cookie clearing even if cleanup fails
      }
    }

    // Clear all auth cookies (HTTP-only session, CSRF token, etc.)
    CookieManager.clearAuthCookies(res);

    // Set cache control headers to prevent browser caching of authenticated content
    (res as any).set({
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
      Pragma: "no-cache",
      Expires: "0",
    });

    logger.info(`[LOGOUT] Logout successful`, {
      userId,
      sid: sid ? `${String(sid).substring(0, 8)}...` : 'none',
    });

    return sendSuccess(res, {}, "Logout successful");
  } catch (error: any) {
    logger.error("[LOGOUT] Logout failed:", error);
    // Always clear cookies even if error occurs
    CookieManager.clearAuthCookies(res);
    return sendSuccess(res, {}, "Logout completed");
  }
};

// Refresh endpoint removed in single-session model
