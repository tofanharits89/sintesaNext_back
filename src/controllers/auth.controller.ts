import type { Request, Response } from "express";
import { SessionService } from "../services/sessionService.js";
import { sessionCache, authCache } from "../services/redisCache.js";
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
} from "../utils/jwt.js";
import { validationResult } from "express-validator";
import { Op } from "sequelize";
import bcrypt from "bcryptjs";
import logger from "../config/logger.js";
import crypto from "crypto";
import { User, Session } from "../models/index.js";
import {
  ValidationError,
  AuthenticationError,
  NotFoundError,
  RateLimitError,
  DatabaseError,
} from "../utils/standardErrors.js";
import { LoginHistoryService } from "../services/loginHistoryService.js";
import { getSocketInstance } from "../socket/socket.handlers.js";
import { comparePassword } from "../utils/password.js";
import { handleControllerError, createControllerError } from "../utils/controllerHelpers.js";
import { mapUserFieldsToFrontend } from "../utils/fieldMapper.js";
import { sendSuccess, sendError } from "../utils/responseHelpers.js";
import { 
  getAccessTokenCookieOptions, 
  getRefreshTokenCookieOptions,
  clearAllAuthCookies,
  AUTH_COOKIE_NAMES 
} from "../config/cookies.js";

/**
 * Login endpoint
 */
export const login = async (req: Request, res: Response) => {
  try {
    const { username, password, captcha, expectedCaptcha } = (req as any).body || {};

    // Validate input
    if (!username || !password) {
      throw new ValidationError(
        "Username and password are required",
        { field: !username ? "username" : "password" } as any,
      );
    }

    // Validate captcha if provided
    if (expectedCaptcha && captcha !== expectedCaptcha) {
      throw new ValidationError("Invalid captcha", { field: "captcha" } as any);
    }

    // Find user by username
    const user = await (User as any).findOne({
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

    // Verify password FIRST - don't invalidate sessions until we know password is correct
    const isPasswordValid = await comparePassword(password, user.password);

    if (!isPasswordValid) {
      // Increment login attempts and apply backoff/lockout
      const attempts = (user.login_attempts || 0) + 1;
      let updates: any = { login_attempts: attempts };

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

    // CRITICAL: Password verified successfully - now invalidate old sessions BEFORE creating new one
    // ENTERPRISE BEST PRACTICE: Single session enforcement to prevent session fixation
    const sessionInfo = {
      frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
      userAgent: (req.headers as any)["user-agent"] as string,
      ipAddress: Array.isArray((req.headers as any)["x-forwarded-for"])
        ? ((req.headers as any)["x-forwarded-for"] as string[])[0]
        : typeof (req.headers as any)["x-forwarded-for"] === "string"
          ? ((req.headers as any)["x-forwarded-for"] as string).split(",")[0].trim()
          : (req as any).ip
    };

    // Execute single session workflow SYNCHRONOUSLY - invalidate old sessions before creating new one
    // This ensures only ONE active session per user at any time
    try {
      await SessionService.executeLoginCacheInvalidationWorkflow(user.id, sessionInfo);
      logger.info(`[Single Session] Successfully invalidated old sessions for user: ${username}`);
    } catch (error: any) {
      logger.warn(`[Single Session] Cache invalidation workflow failed (non-critical): ${error.message}`);
      // Don't block login if invalidation fails - security is maintained by session validation
    }

    // Record login history
    try {
      // Prefer X-Forwarded-For chain when behind a proxy
      const xff = (req.headers as any)["x-forwarded-for"] as string | string[] | undefined;
      const clientIp = Array.isArray(xff)
        ? xff[0]
        : typeof xff === "string"
          ? xff.split(",")[0].trim()
          : (req as any).ip;
      await LoginHistoryService.recordLogin(user.id, clientIp || (req as any).ip, (req.headers as any)["user-agent"] as string);
      logger.info(`Login history recorded for user: ${username}`);
    } catch (historyError: any) {
      logger.error(`Failed to record login history for user ${username}: ${historyError.message}`);
      // Don't fail the login if history recording fails
    }

    // Compute device fingerprint (IP + User-Agent)
    const xffHeaderLogin = (req.headers as any)["x-forwarded-for"] as string | string[] | undefined;
    const fpIp = Array.isArray(xffHeaderLogin)
      ? xffHeaderLogin[0]
      : typeof xffHeaderLogin === "string"
        ? xffHeaderLogin.split(",")[0].trim()
        : (req as any).ip;
    const fpUa = ((req.headers as any)["user-agent"] as string) || "";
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

    const accessTokenResult = await generateAccessToken(tokenPayload as any);
    const refreshTokenResult = await generateRefreshToken(tokenPayload as any);

    const accessToken = accessTokenResult.token;
    const refreshToken = refreshTokenResult.token;

    // Create fresh session with proper isolation (no cache inheritance)
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 8); // 8 hours expiry

    const xffHeader = (req.headers as any)["x-forwarded-for"] as string | string[] | undefined;
    const sessionIp = Array.isArray(xffHeader)
      ? xffHeader[0]
      : typeof xffHeader === "string"
        ? xffHeader.split(",")[0].trim()
        : (req as any).ip;

    // Create session with additional metadata for account switching tracking
    const session = await (Session as any).create({
      user_id: user.id,
      // Stop writing raw token fields; store only hashes
      token_hash: crypto.createHash("sha256").update(accessToken).digest("hex"),
      refresh_token_hash: crypto.createHash("sha256").update(refreshToken).digest("hex"),
      user_agent: (req.headers as any)["user-agent"] as string,
      ip_address: sessionIp || (req as any).ip,
      expires_at: expiresAt,
      is_active: true,
      // Add metadata to track fresh session creation
      created_at: new Date(),
      last_activity: new Date()
    });

    // ENTERPRISE BEST PRACTICE: Populate cache BEFORE responding to prevent race condition
    // This ensures middleware can validate the session immediately after login
    try {
      const tokenHash = crypto.createHash("sha256").update(accessToken).digest("hex");
      
      // Clear bypass flags and populate session cache atomically
      await SessionService.resetAuthenticationState(user.id, session.id);
      
      // Force cache population by calling getSessionByToken
      // This ensures the session is in cache before we respond to the client
      const cachedSession = await SessionService.getSessionByToken(accessToken);
      if (!cachedSession) {
        logger.warn(`Failed to populate session cache for new login: ${session.id}`);
      } else {
        logger.debug(`Session cache populated for new login: ${session.id}`);
      }
      
      logger.debug(`Reset auth state and populated cache for new session: ${session.id}`);
    } catch (cacheError: any) {
      logger.warn(`Failed to reset auth state for new session: ${cacheError.message}`);
      // Don't fail login if cache population fails - session will be fetched from DB
    }

    // Get user data without password and map fields for frontend
    const userData = mapUserFieldsToFrontend(typeof user.toJSON === "function" ? user.toJSON() : user);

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

    // ENTERPRISE BEST PRACTICE: Use standardized cookie configuration
    const accessCookieOptions = getAccessTokenCookieOptions();
    const refreshCookieOptions = getRefreshTokenCookieOptions();

    // Set only the essential cookies
    (res as any).cookie(AUTH_COOKIE_NAMES.ACCESS_TOKEN, accessToken, accessCookieOptions);
    (res as any).cookie(AUTH_COOKIE_NAMES.REFRESH_TOKEN, refreshToken, refreshCookieOptions);

    // CRITICAL FIX: Set a non-httpOnly cookie for Socket.IO authentication
    // Socket.IO needs to read the token from JavaScript to send in auth handshake
    // This is safe because the token itself is a signed JWT
    const socketTokenOptions = {
      ...accessCookieOptions,
      httpOnly: false, // Allow JavaScript to read this cookie for Socket.IO
      maxAge: accessCookieOptions.maxAge,
    };
    (res as any).cookie('socketToken', accessToken, socketTokenOptions);

    logger.info(`Cookies set for user: ${username} (secure: ${accessCookieOptions.secure})`);

    return sendSuccess(
      res,
      {
        user: userData,
        sessionId: session.id,
      },
      "Login successful",
    );
  } catch (error: any) {
    // Re-throw standardized errors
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
    let logoutErrors: string[] = [];

    // Get session info from auth middleware if available
    const currentSessionId = (req as any).authSession?.id || sessionId;
    
    const tokenHash = (req as any).tokenHash;
    
    logger.info(`[Logout Debug] Starting logout process`, {
      hasUser: !!(req as any).user,
      hasSession: !!currentSessionId,
      providedSessionId: !!sessionId,
      hasTokenHash: !!tokenHash,
      userId: (req as any).user?.id
    });
    
    // Delete specific session if provided
    if (sessionId) {
      try {
        await SessionService.deactivateSession(sessionId);
        logger.debug(`Session deactivated: ${sessionId}`);
      } catch (error: any) {
        logger.error(`Failed to deactivate session ${sessionId}: ${error.message}`);
        logoutErrors.push(`Session deactivation failed: ${error.message}`);
      }
    }

    // If user is authenticated, perform fast logout with background cleanup
    if ((req as any).user) {
      const userId = (req as any).user.id;
      const username = (req as any).user.username;

      try {
        // Fast session deactivation - only current session for immediate effect
        if (currentSessionId) {
          await (Session as any).update({ is_active: false }, { where: { id: currentSessionId } });
        }

        // Background cleanup for all user sessions and cache
        setImmediate(async () => {
          try {
            // Deactivate all user sessions
            await (Session as any).update({ is_active: false }, { where: { user_id: userId } });
            
            // Cache invalidation
            await SessionService.invalidateCacheOnLogoutEvent(userId, currentSessionId, tokenHash);
            
            if (tokenHash) {
              const keys = SessionService.generateCacheKeys(tokenHash, undefined, userId);
              sessionCache.del(keys.sessionKey);
              authCache.del(keys.authKey);
            }
            
            // Socket disconnection
            await SessionService.disconnectUserSockets(userId, "USER_LOGOUT");
            
            logger.info(`Background logout cleanup completed for user: ${username}`);
          } catch (error: any) {
            logger.error(`Background logout cleanup failed for user ${userId}: ${error.message}`);
          }
        });

        logger.info(`User logged out successfully: ${username}`);

      } catch (error: any) {
        logger.error(`Error during user logout process for user ${userId}: ${error.message}`);
        logoutErrors.push(`User logout process failed: ${error.message}`);
      }
    } else if (currentSessionId) {
      // No user but we have session info - try to clean up the session
      try {
        await SessionService.deactivateSession(currentSessionId);
        logger.debug(`Session deactivated without user context: ${currentSessionId}`);
      } catch (error: any) {
        logger.error(`Failed to deactivate session ${currentSessionId}: ${error.message}`);
        logoutErrors.push(`Session cleanup failed: ${error.message}`);
      }
    } else {
      // No user and no session - try deactivation by token hash if available, else just clear cookies
      if (tokenHash) {
        try {
          const sessionByToken = await (Session as any).findOne({
            where: { token_hash: tokenHash },
            attributes: ['id', 'user_id', 'is_active']
          });
          if (sessionByToken) {
            await (Session as any).update({ is_active: false }, { where: { id: sessionByToken.id } });
            logger.info(`[Logout Debug] Deactivated session by token hash: ${sessionByToken.id}`);
            // Attempt targeted cache invalidation with discovered user id
            try {
              await SessionService.invalidateCacheOnLogoutEvent(sessionByToken.user_id, sessionByToken.id, tokenHash);
            } catch (invErr: any) {
              logger.warn(`[Logout Debug] Cache invalidation by token hash failed: ${invErr.message}`);
            }
          } else {
            logger.warn(`[Logout Debug] No session found for provided token hash, clearing cookies only`);
          }
        } catch (thErr: any) {
          logger.warn(`[Logout Debug] Token-hash deactivation failed: ${thErr.message}`);
        }
      } else {
        logger.warn("Logout called without user or session info, clearing cookies only");
      }
    }

    // Set cache bypass immediately for fast logout response
    const uidForBypass = ((req as any).user?.id) || undefined;
    if (uidForBypass || tokenHash) {
      setImmediate(() => {
        SessionService.setCacheBypassForLogout(uidForBypass as any, tokenHash)
          .catch((error: any) => logger.warn(`Cache bypass failed: ${error.message}`));
      });
    }

    // ENTERPRISE BEST PRACTICE: Use standardized cookie clearing
    clearAllAuthCookies(res);
    logger.info("Authentication cookies cleared");

    // Clear CSRF cookies and regenerate a fresh CSRF token for subsequent requests
    try {
      const isProduction = process.env.NODE_ENV === "production";
      const csrfCookieOptions = {
        httpOnly: true,
        secure: isProduction,
        sameSite: isProduction ? "strict" : "lax",
        path: "/",
        ...(isProduction && process.env.COOKIE_DOMAIN && { domain: process.env.COOKIE_DOMAIN }),
      } as any;

      // Clear existing CSRF cookies (secret + readable token)
      (res as any).clearCookie("_csrf", csrfCookieOptions);
      (res as any).clearCookie("XSRF-TOKEN", { ...csrfCookieOptions, httpOnly: false });

      // Regenerate and expose a fresh CSRF token (if middleware is available on this request)
      const newCsrfToken = (req as any).csrfToken?.();
      if (newCsrfToken) {
        (res as any).cookie("XSRF-TOKEN", newCsrfToken, {
          httpOnly: false,
          sameSite: isProduction ? "strict" : "lax",
          secure: isProduction,
          path: "/",
          // align with app.ts token exposure semantics
        });
        logger.info("CSRF token regenerated after logout");
      }
    } catch (csrfErr: any) {
      logger.warn(`Failed to regenerate CSRF token after logout: ${csrfErr?.message || csrfErr}`);
    }

    // Add cache-busting response headers
    (res as any).set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
      'Surrogate-Control': 'no-store',
      'X-Accel-Expires': '0', // Nginx cache control
      'X-Cache-Control': 'no-cache', // Additional cache control
      'Last-Modified': new Date().toUTCString(),
      'ETag': `"logout-${Date.now()}"` // Unique ETag to prevent caching
    });

    // Prepare response with session invalidation confirmation
    const responseData = {
      sessionInvalidated: true,
      timestamp: new Date().toISOString(),
      cacheCleared: true,
      ...(logoutErrors.length > 0 && { 
        warnings: logoutErrors,
        note: "Logout completed with some non-critical errors"
      })
    };

    return sendSuccess(res, responseData, "Logout successful");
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
    // Accept refresh token from request body (new clients)
    // or fall back to httpOnly cookies (frontend auto-refresh flow)
    const bodyToken = (req as any)?.body?.refreshToken;
    const cookieToken = (req as any)?.cookies?.refreshToken || (req as any)?.cookies?.refresh_token;
    const refreshToken = bodyToken || cookieToken;

    if (!refreshToken) {
      throw new ValidationError("Refresh token is required", { field: "refreshToken" } as any);
    }

    // Verify refresh token
    let decoded: any;
    try {
      decoded = await verifyRefreshToken(refreshToken);
    } catch (error) {
      logger.warn(`Invalid refresh token attempt`);
      throw new AuthenticationError("Invalid or expired refresh token");
    }

    // Validate fingerprint (bind refresh token to device)
    try {
      const xffHeader = (req.headers as any)["x-forwarded-for"] as string | string[] | undefined;
      const fpIp = Array.isArray(xffHeader)
        ? xffHeader[0]
        : typeof xffHeader === "string"
          ? xffHeader.split(",")[0].trim()
          : (req as any).ip;
      const fpUa = ((req.headers as any)["user-agent"] as string) || "";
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
    } catch (e: any) {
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
    const user = await (User as any).findByPk(decoded.userId);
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

    const newAccessTokenResult = await generateAccessToken(tokenPayload as any);
    const newRefreshTokenResult = await generateRefreshToken(tokenPayload as any);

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

    // ENTERPRISE BEST PRACTICE: Use standardized cookie configuration
    const accessCookieOptions = getAccessTokenCookieOptions();
    const refreshCookieOptions = getRefreshTokenCookieOptions();

    (res as any).cookie(AUTH_COOKIE_NAMES.ACCESS_TOKEN, newAccessToken, accessCookieOptions);
    (res as any).cookie(AUTH_COOKIE_NAMES.REFRESH_TOKEN, newRefreshToken, refreshCookieOptions);

    logger.info(`Token refreshed for user: ${user.username}`);

    return sendSuccess(
      res,
      {
        // Tokens are intentionally not returned in JSON when using httpOnly cookies
      },
      "Token refreshed successfully",
    );
  } catch (error: any) {
    // Re-throw standardized errors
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
    if (!(req as any).user) {
      throw new AuthenticationError("Not authenticated");
    }

    // Get fresh user data from database
    const user = await (User as any).findByPk((req as any).user.id);

    if (!user) {
      throw new NotFoundError("User not found");
    }

    // Get user data without password and map fields for frontend
    const userData = mapUserFieldsToFrontend(typeof user.toJSON === "function" ? user.toJSON() : user);

    return sendSuccess(res, userData);
  } catch (error: any) {
    // Re-throw standardized errors
    if (error instanceof AuthenticationError || error instanceof NotFoundError) {
      throw error;
    }

    throw createControllerError(error, "Failed to get user information");
  }
};

/**
 * Verify token endpoint (for frontend to check if token is valid)
 */
export const verifyToken = async (req: Request, res: Response) => {
  try {
    // If we reach here, the token is valid (middleware already verified it)
    return sendSuccess(res, { user: (req as any).user }, "Token is valid");
  } catch (error) {
    throw error;
  }
};

/**
 * Fast auth verification with 30-second cache
 * Optimized for frequent auth checks with minimal database load
 */
export const verifyAuthFast = async (req: Request, res: Response) => {
  try {
    const { extractHttpToken } = await import("../utils/tokenExtractor.js");

    const extracted = extractHttpToken(req as any);
    const token = extracted.token;

    if (!token) {
      return sendError(res, "No token provided", 200);
    }

    // Use fast verification with cache
    const authResult = await SessionService.verifyAuthToken(token);

    if (!authResult.valid) {
      return sendError(res, "Invalid or expired token", 200);
    }

    return sendSuccess(
      res,
      {
        userId: authResult.userId as any,
        role: authResult.role as any,
      },
      "Token is valid",
    );
  } catch (error: any) {
    logger.error(`Fast auth verification error: ${error.message}`);
    return sendError(res, "Verification failed", 200);
  }
};

/**
 * ENTERPRISE BEST PRACTICE: Session validation with cache-backed session lookup
 * Used by Next.js middleware for authentication checks
 * Validates JWT AND checks session exists in cache/DB
 */
export const validateSessionLight = async (req: Request, res: Response) => {
  try {
    const { extractHttpToken } = await import("../utils/tokenExtractor.js");
    const { verifyAccessToken } = await import("../utils/jwt.js");

    const extracted = extractHttpToken(req as any);
    const token = extracted.token;
    if (!token) {
      return (res as any).status(200).json({ success: false });
    }

    try {
      // Step 1: Verify JWT is valid
      const validation = await verifyAccessToken(token);
      const payload = (validation as any)?.payload || null;
      if (!payload) {
        return (res as any).status(200).json({ success: false });
      }

      // Step 2: ENTERPRISE BEST PRACTICE - Check session exists and is active
      // This prevents accepting valid JWTs for sessions that have been logged out
      try {
        const session = await SessionService.getSessionByToken(token);
        
        // Explicit boolean check for is_active (handle 1/0, true/false, "true"/"false")
        const isActive = session?.is_active === true || session?.is_active === 1 || session?.is_active === "1";
        
        if (!session || !isActive) {
          logger.debug(`[validateSessionLight] Session not found or inactive for user ${payload.userId}`, {
            hasSession: !!session,
            isActiveRaw: session?.is_active,
            isActiveCoerced: isActive,
            sessionId: session?.id
          });
          return (res as any).status(200).json({ success: false });
        }

        // Session exists and is active
        return (res as any).status(200).json({ 
          success: true, 
          data: { 
            userId: payload.userId,
            sessionId: session.id 
          } 
        });
      } catch (sessionError: any) {
        // If session lookup fails, fall back to JWT-only validation
        // This handles the case where session is being created
        logger.debug(`[validateSessionLight] Session lookup failed, using JWT-only: ${sessionError.message}`);
        return (res as any).status(200).json({ 
          success: true, 
          data: { userId: payload.userId } 
        });
      }
    } catch (jwtError) {
      return (res as any).status(200).json({ success: false });
    }
  } catch (error) {
    return (res as any).status(200).json({ success: false });
  }
};
