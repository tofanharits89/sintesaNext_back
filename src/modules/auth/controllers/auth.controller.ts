import type { Request, Response } from "express";
import logger from "../../../config/logger.js";
import {
  ValidationError,
  AuthenticationError,
  NotFoundError,
  RateLimitError,
} from "../../../utils/standardErrors.js";
import { sendSuccess, sendError } from "../../../utils/responseHelpers.js";
import { createControllerError } from "../../../utils/controllerHelpers.js";
import {
  getAccessTokenCookieOptions,
  getRefreshTokenCookieOptions,
  clearAllAuthCookies,
  AUTH_COOKIE_NAMES,
  getCookieConfig,
} from "../../../config/cookies.js";
import {
  LoginHandler,
  LogoutHandler,
  TokenRefreshHandler,
  SessionValidationHandler,
} from "../handlers/index.js";
import { extractHttpToken } from "../../../utils/tokenExtractor.js";

/**
 * Login endpoint
 */
export const login = async (req: Request, res: Response) => {
  try {
    const { username, password, captcha, expectedCaptcha, rememberMe } = (req as any).body || {};

    const result = await LoginHandler.handle(
      { username, password, captcha, expectedCaptcha, rememberMe },
      req,
    );

    // Set cookies
    const accessCookieOptions = getAccessTokenCookieOptions();
    const refreshCookieOptions = getRefreshTokenCookieOptions();

    logger.info(`[Login] Cookie configuration:`, {
      secure: accessCookieOptions.secure,
      sameSite: accessCookieOptions.sameSite,
      path: accessCookieOptions.path,
      domain: accessCookieOptions.domain || "not set",
      httpOnly: accessCookieOptions.httpOnly,
    });

    (res as any).cookie(AUTH_COOKIE_NAMES.ACCESS_TOKEN, result.accessToken, accessCookieOptions);
    (res as any).cookie(
      AUTH_COOKIE_NAMES.REFRESH_TOKEN,
      result.refreshToken,
      refreshCookieOptions,
    );

    logger.info(`Cookies set for user: ${username}`);

    return sendSuccess(
      res,
      {
        user: result.user,
        sessionId: result.sessionId,
      },
      "Login successful",
    );
  } catch (error: any) {
    if (
      error instanceof ValidationError ||
      error instanceof AuthenticationError ||
      error instanceof RateLimitError
    ) {
      throw error;
    }
    throw createControllerError(error, "Login failed");
  }
};

/**
 * Logout endpoint
 */
export const logout = async (req: Request, res: Response) => {
  try {
    const { refreshToken, sessionId } = (req as any).body || {};

    const input = {
      refreshToken,
      sessionId,
      currentSessionId: (req as any).authSession?.id || sessionId,
      tokenHash: (req as any).tokenHash,
      userId: (req as any).user?.id,
    };

    const result = await LogoutHandler.handle(input, req);

    // Clear cookies
    logger.debug(`[Logout Debug] Existing cookies before clearing:`, {
      cookies: Object.keys((req as any).cookies || {}),
    });

    clearAllAuthCookies(res);
    logger.info("Authentication cookies cleared");

    // Clear and regenerate CSRF token
    try {
      const base = getCookieConfig();
      const csrfHttpOnly = { ...base, httpOnly: true } as any;
      const csrfReadable = { ...base, httpOnly: false } as any;

      (res as any).clearCookie("_csrf", csrfHttpOnly);
      (res as any).clearCookie("XSRF-TOKEN", csrfReadable);

      const newCsrfToken = (req as any).csrfToken?.();
      if (newCsrfToken) {
        (res as any).cookie("XSRF-TOKEN", newCsrfToken, csrfReadable);
        logger.info("CSRF token regenerated after logout");
      }
    } catch (csrfErr: any) {
      logger.warn(`Failed to regenerate CSRF token: ${csrfErr?.message || csrfErr}`);
    }

    // Add cache-busting headers
    (res as any).set({
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
      Pragma: "no-cache",
      Expires: "0",
      "Surrogate-Control": "no-store",
      "X-Accel-Expires": "0",
      "X-Cache-Control": "no-cache",
      "Last-Modified": new Date().toUTCString(),
      ETag: `"logout-${Date.now()}"`,
    });

    return sendSuccess(res, result, "Logout successful");
  } catch (error: any) {
    logger.error(`Logout process failed: ${error.message}`);
    throw createControllerError(error, "Logout failed");
  }
};

/**
 * Refresh token endpoint
 */
export const refreshToken = async (req: Request, res: Response) => {
  try {
    const result = await TokenRefreshHandler.handle(req);

    // Set cookies
    const accessCookieOptions = getAccessTokenCookieOptions();
    const refreshCookieOptions = getRefreshTokenCookieOptions();

    (res as any).cookie(AUTH_COOKIE_NAMES.ACCESS_TOKEN, result.accessToken, accessCookieOptions);
    (res as any).cookie(
      AUTH_COOKIE_NAMES.REFRESH_TOKEN,
      result.refreshToken,
      refreshCookieOptions,
    );

    return sendSuccess(res, {}, "Token refreshed successfully");
  } catch (error: any) {
    if (error instanceof ValidationError || error instanceof AuthenticationError) {
      throw error;
    }
    throw createControllerError(error, "Token refresh failed");
  }
};

/**
 * Get current user info
 */
export const getMe = async (req: Request, res: Response) => {
  try {
    const userData = await SessionValidationHandler.getCurrentUser(req);
    return sendSuccess(res, userData);
  } catch (error: any) {
    if (error instanceof AuthenticationError || error instanceof NotFoundError) {
      throw error;
    }
    throw createControllerError(error, "Failed to get user information");
  }
};

/**
 * Verify token endpoint
 */
export const verifyToken = async (req: Request, res: Response) => {
  try {
    return sendSuccess(res, { user: (req as any).user }, "Token is valid");
  } catch (error) {
    throw error;
  }
};

/**
 * Fast auth verification with cache
 */
export const verifyAuthFast = async (req: Request, res: Response) => {
  try {
    const extracted = extractHttpToken(req as any);
    const token = extracted.token;

    if (!token) {
      return sendError(res, "No token provided", 200);
    }

    const result = await SessionValidationHandler.verifyAuthFast(token, req);

    if (!result.valid) {
      return sendError(res, "Invalid or expired token", 200);
    }

    return sendSuccess(
      res,
      {
        userId: result.userId,
        role: result.role,
      },
      "Token is valid",
    );
  } catch (error: any) {
    logger.error(`Fast auth verification error: ${error.message}`);
    return sendError(res, "Verification failed", 200);
  }
};

/**
 * Session validation for middleware
 */
export const validateSessionLight = async (req: Request, res: Response) => {
  try {
    const extracted = extractHttpToken(req as any);
    const token = extracted.token;

    if (!token) {
      return (res as any).status(200).json({ success: false });
    }

    const result = await SessionValidationHandler.validateSessionLight(token, req);
    return (res as any).status(200).json(result);
  } catch (error) {
    return (res as any).status(200).json({ success: false });
  }
};

/**
 * Invalidate all sessions for a specific user
 */
export const invalidateUserSessions = async (req: Request, res: Response) => {
  try {
    const { userId } = (req as any).params;

    if (!userId) {
      throw new ValidationError("User ID is required");
    }

    // Import Session model and SessionService
    const { Session } = await import("../../../models/index.js");
    const { SessionService } = await import("../services/session/index.js");

    // Find all active sessions for the user
    const sessions = await Session.findAll({
      where: {
        user_id: userId,
        is_active: true,
      },
      attributes: ["id", "token_hash", "user_id"],
    });

    if (sessions.length === 0) {
      return sendSuccess(res, { invalidatedCount: 0 }, "No active sessions found for user");
    }

    // Deactivate all sessions
    let invalidatedCount = 0;
    for (const session of sessions) {
      try {
        await SessionService.deactivateSession(session.id);
        invalidatedCount++;
      } catch (err: any) {
        logger.error(`Failed to deactivate session ${session.id}: ${err.message}`);
      }
    }

    // Invalidate all user caches
    await SessionService.invalidateUserCaches(userId);

    // Disconnect all user sockets
    await SessionService.disconnectUserSockets(userId, "ALL_SESSIONS_INVALIDATED");

    logger.info(`Invalidated ${invalidatedCount} sessions for user ${userId}`);

    return sendSuccess(
      res,
      { invalidatedCount, totalSessions: sessions.length },
      "User sessions invalidated successfully",
    );
  } catch (error: any) {
    if (error instanceof ValidationError) {
      throw error;
    }
    throw createControllerError(error, "Failed to invalidate user sessions");
  }
};
