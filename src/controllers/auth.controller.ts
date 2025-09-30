import type { Request, Response } from "express";
import { SessionService } from "../services/sessionService.js";
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
} from "../utils/jwt.js";
import { sessionConfig, SessionTimeoutManager } from "../config/sessionConfig.js";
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
import { generateDeviceFingerprint, validateDeviceFingerprint } from "../utils/deviceFingerprint.js";
import { SessionValidationService } from "../services/sessionValidation.js";
import { sessionCache, authCache } from "../services/redisCache.js";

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

    // Execute cache invalidation in background to avoid blocking login
    const sessionInfo = {
      frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
      userAgent: (req.headers as any)["user-agent"] as string,
      ipAddress: Array.isArray((req.headers as any)["x-forwarded-for"])
        ? ((req.headers as any)["x-forwarded-for"] as string[])[0]
        : typeof (req.headers as any)["x-forwarded-for"] === "string"
          ? ((req.headers as any)["x-forwarded-for"] as string).split(",")[0].trim()
          : (req as any).ip
    };

    // Verify password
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

    // Generate device fingerprint for session binding
    const deviceInfo = generateDeviceFingerprint(req);
    const fingerprint = deviceInfo.fingerprint;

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

    // Invalidate existing sessions FIRST (single-session enforcement) - SYNCHRONOUS
    // Get all existing active sessions before deactivating them
    const existingSessions = await (Session as any).findAll({
      where: { 
        user_id: user.id,
        is_active: true
      },
      attributes: ['id', 'token_hash', 'refresh_token_hash', 'user_agent', 'ip_address']
    });
    
    // Deactivate all existing sessions for this user immediately and invalidate their auth cache
    for (const existingSession of existingSessions) {
      // Deactivate session
      await (Session as any).update(
        { is_active: false },
        { where: { id: existingSession.id } }
      );
      
      // Invalidate auth cache for this specific session
      if (existingSession.token_hash) {
        const keys = SessionService.generateCacheKeys(existingSession.token_hash, undefined, user.id);
        authCache.del(keys.authKey);
        sessionCache.del(keys.sessionKey);
        
        // CRITICAL: Set bypass flag to prevent stale cache from being served
        // This ensures that even if the cache deletion doesn't propagate immediately,
        // the next auth check will fail
        const bypassKey = `bypass:token:${existingSession.token_hash}`;
        sessionCache.set(bypassKey, {
          bypassed: true,
          reason: 'SESSION_INVALIDATED_BY_NEW_LOGIN',
          timestamp: new Date().toISOString(),
          userId: user.id
        }, 300); // 5 minutes TTL
        
        logger.debug(`Invalidated auth cache and set bypass flag for deactivated session: ${existingSession.id}`);
      }
    }
    
    // SYNCHRONOUS cache invalidation for immediate effect
    await SessionService.executeLoginCacheInvalidationWorkflow(user.id, sessionInfo);
    
    // CRITICAL: Clear user-level bypass flag IMMEDIATELY after invalidation
    // This prevents the NEW session from being blocked by user-level bypass
    const userBypassKey = `bypass:user:${user.id}`;
    sessionCache.del(userBypassKey);
    logger.debug(`[Login] Cleared user-level bypass flag before creating new session`);
    
    // Notify other sessions about expiration via socket
    const io = getSocketInstance();
    if (io) {
      io.to(`user:${user.id}`).emit("session:expired", {
        reason: "NEW_LOGIN",
        message: "Your session has expired due to a new login from another device",
        timestamp: new Date().toISOString(),
        deviceFingerprint: fingerprint // Include new device fingerprint
      });
    }
    
    logger.info(`Session invalidation completed for user: ${user.username}, invalidated ${existingSessions.length} sessions`);

    // Create fresh session AFTER invalidating existing ones AND clearing user bypass
    // Use enterprise-grade session config: absolute timeout of 24 hours
    const expiresAt = new Date(Date.now() + sessionConfig.absoluteSessionTimeout * 1000);

    const xffHeader = (req.headers as any)["x-forwarded-for"] as string | string[] | undefined;
    const sessionIp = Array.isArray(xffHeader)
      ? xffHeader[0]
      : typeof xffHeader === "string"
        ? xffHeader.split(",")[0].trim()
        : (req as any).ip;

    // Create session with device fingerprint for strict device binding
    const session = await (Session as any).create({
      user_id: user.id,
      token_hash: crypto.createHash("sha256").update(accessToken).digest("hex"),
      refresh_token_hash: crypto.createHash("sha256").update(refreshToken).digest("hex"),
      user_agent: (req.headers as any)["user-agent"] as string,
      ip_address: sessionIp || (req as any).ip,
      expires_at: expiresAt,
      is_active: true,
      device_fingerprint: fingerprint, // Store device fingerprint for validation
      created_at: new Date(),
      last_activity: new Date()
    });

    // Validate session security and check for concurrent sessions
    try {
      const validationResult = await SessionValidationService.validateSessionSecurity(
        user.id,
        session.id,
        fingerprint
      );
      
      if (validationResult.suspiciousActivity) {
        logger.warn(`Suspicious activity detected during login for user: ${username}`, {
          reason: validationResult.reason,
          action: validationResult.action
        });
      }
      
      // Clean up any expired sessions
      await SessionValidationService.cleanupExpiredUserSessions(user.id);
    } catch (validationError: any) {
      logger.warn(`Session validation failed for user ${username}: ${validationError.message}`);
    }

    // Clear any bypass flags that might prevent session validation for the NEW session
    try {
      const newTokenHash = crypto.createHash("sha256").update(accessToken).digest("hex");
      
      // CRITICAL: Clear bypass flag for the NEW token to prevent login loop
      // The bypass flags were set for OLD sessions, not the new one
      const newTokenBypassKey = `bypass:token:${newTokenHash}`;
      const hadTokenBypass = sessionCache.has(newTokenBypassKey);
      sessionCache.del(newTokenBypassKey);
      
      // Also clear user-level bypass that might affect the new session
      const userBypassKey = `bypass:user:${user.id}`;
      const hadUserBypass = sessionCache.has(userBypassKey);
      sessionCache.del(userBypassKey);
      
      // Only clear bypass flags, don't invalidate the session cache we just created
      await SessionService.resetAuthenticationState(user.id, session.id);
      
      logger.info(`[Login] Cleared bypass flags for new session ${session.id}: tokenBypass=${hadTokenBypass}, userBypass=${hadUserBypass}, tokenHash=${newTokenHash.substring(0, 8)}...`);
    } catch (cacheError: any) {
      logger.warn(`Failed to reset auth state for new session: ${cacheError.message}`);
    }

    // Get user data without password and map fields for frontend
    const userData = mapUserFieldsToFrontend(typeof user.toJSON === "function" ? user.toJSON() : user);

    logger.info(`User logged in successfully: ${username}`);

    // Emit login event to socket for admin notifications
    const socketInstance = getSocketInstance();
    if (socketInstance) {
      socketInstance.to("role:super_admin")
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
    const cookieDomain = process.env.COOKIE_DOMAIN;

    const accessCookieOptions = {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? "strict" : "lax",
      maxAge: sessionConfig.cookieMaxAge.access, // Enterprise: 30 minutes
      path: "/",
      ...(isProduction && cookieDomain ? { domain: cookieDomain } : {}),
    };

    const refreshCookieOptions = {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? "strict" : "lax",
      maxAge: sessionConfig.cookieMaxAge.refresh, // Enterprise: 7 days
      path: "/",
      ...(isProduction && cookieDomain ? { domain: cookieDomain } : {}),
    };

    // Set only the essential cookies
    (res as any).cookie("accessToken", accessToken, accessCookieOptions);
    (res as any).cookie("refreshToken", refreshToken, refreshCookieOptions);

    logger.info(`Cookies set for user: ${username} (secure: ${isProduction})`);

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

    // If user is authenticated, perform fast logout with synchronous critical invalidation and background cleanup
    if ((req as any).user) {
      const userId = (req as any).user.id;
      const username = (req as any).user.username;

      try {
        // Fast session deactivation - only current session for immediate effect
        if (currentSessionId) {
          await (Session as any).update({ is_active: false }, { where: { id: currentSessionId } });
        }

        // Synchronously set bypass and invalidate caches for this logout event to prevent re-auth
        try {
          if (userId) {
            await SessionService.setCacheBypassForLogout(userId as any, tokenHash);
          }
          await SessionService.invalidateCacheOnLogoutEvent(userId as any, currentSessionId as any, tokenHash);
        } catch (criticalInvErr: any) {
          logger.warn(`[Logout Debug] Immediate cache invalidation failed: ${criticalInvErr.message}`);
          logoutErrors.push(`Immediate cache invalidation warning: ${criticalInvErr.message}`);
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
            // Set bypass and perform immediate targeted invalidation
            try {
              await SessionService.setCacheBypassForLogout(sessionByToken.user_id as any, tokenHash);
              await SessionService.invalidateCacheOnLogoutEvent(sessionByToken.user_id as any, sessionByToken.id as any, tokenHash);
            } catch (invErr2: any) {
              logger.warn(`[Logout Debug] Immediate cache invalidation by token hash failed: ${invErr2.message}`);
            }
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

    // Clear authentication cookies with proper domain/path settings
    const isProduction = process.env.NODE_ENV === "production";
    const cookieOptions = {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? "strict" : "lax",
      path: "/",
      // Add domain clearing for production environments
      ...(isProduction && process.env.COOKIE_DOMAIN && { domain: process.env.COOKIE_DOMAIN })
    };

    // Clear essential cookies (base)
    (res as any).clearCookie("accessToken", cookieOptions);
    (res as any).clearCookie("refreshToken", cookieOptions);

    // Clear legacy cookies for backward compatibility (temporary)
    (res as any).clearCookie("access_token", cookieOptions);
    (res as any).clearCookie("authToken", cookieOptions);
    (res as any).clearCookie("auth_token", cookieOptions);
    (res as any).clearCookie("token", cookieOptions);
    (res as any).clearCookie("refresh_token", cookieOptions);
    (res as any).clearCookie("authState", { ...cookieOptions, httpOnly: false });

    // Aggressive multi-domain clear for dev/prod mismatch scenarios
    try {
      // Derive current request host and its base domain for wider clearing
      const hostHeader = (req.headers as any)["host"] as string | undefined;
      let currentHostDomain: string | undefined = undefined;
      let baseDomain: string | undefined = undefined;
      if (hostHeader) {
        currentHostDomain = hostHeader.split(":")[0];
        const parts = currentHostDomain.split(".");
        if (parts.length >= 2) {
          baseDomain = `.${parts.slice(-2).join(".")}`;
        }
      }

      const domains = [
        undefined,
        process.env.COOKIE_DOMAIN,
        currentHostDomain,
        baseDomain,
        "localhost",
        "127.0.0.1",
      ].filter(Boolean) as string[];

      const base = {
        httpOnly: true,
        secure: isProduction,
        sameSite: isProduction ? "strict" : "lax",
        path: "/",
        maxAge: 0,
      } as any;

      for (const d of domains) {
        const opts = d ? { ...base, domain: d } : base;
        (res as any).clearCookie("accessToken", opts);
        (res as any).clearCookie("refreshToken", opts);
        (res as any).clearCookie("access_token", opts);
        (res as any).clearCookie("refresh_token", opts);
        (res as any).clearCookie("authToken", opts);
        (res as any).clearCookie("auth_token", opts);
      }
    } catch (e: any) {
      logger.warn(`Aggressive cookie clear failed: ${e?.message || e}`);
    }

    logger.info("Authentication cookies cleared");

    // Clear CSRF cookies and regenerate a fresh CSRF token for subsequent requests
    try {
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

    // Device fingerprint validation is now handled with session validation
    const currentDevice = generateDeviceFingerprint(req);

    // Check if refresh token exists in database using cached service
    const session = await SessionService.getSessionByRefreshToken(refreshToken, {
      deviceFingerprint: currentDevice.fingerprint,
    });

    if (!session) {
      logger.warn(`Refresh token not found in database`);
      throw new AuthenticationError("Invalid refresh token");
    }
    
    // CRITICAL: Explicitly check if session is active
    // This prevents refresh from working on sessions invalidated by another device login
    if (session.is_active !== true) {
      logger.warn(`Refresh token session is inactive`, {
        sessionId: session.id,
        userId: decoded.userId,
        reason: 'Session was invalidated (likely by new device login)'
      });
      throw new AuthenticationError("Session has been invalidated");
    }

    // Validate device fingerprint for refresh token
    if (session.device_fingerprint) {
      const validation = validateDeviceFingerprint(
        currentDevice,
        session.device_fingerprint,
        session.id
      );
      
      if (!validation.valid) {
        logger.warn("Refresh token device fingerprint validation failed", {
          sessionId: session.id,
          reason: validation.reason
        });
        
        // Deactivate compromised session
        await SessionService.deactivateSession(session.id);
        throw new AuthenticationError("Device fingerprint mismatch");
      }
    }

    // Get user
    const user = await (User as any).findByPk(decoded.userId);
    if (!user || user.status !== "active") {
      throw new AuthenticationError("User not found or disabled");
    }

    // Generate new tokens with current device fingerprint (maintain device binding)
    const currentFingerprint = currentDevice.fingerprint;
    
    const tokenPayload = {
      id: user.id,
      userId: user.id,
      username: user.username,
      role: user.role,
      fingerprint: currentFingerprint, // Use current device fingerprint
    };

    const newAccessTokenResult = await generateAccessToken(tokenPayload as any);
    const newRefreshTokenResult = await generateRefreshToken(tokenPayload as any);

    const newAccessToken = newAccessTokenResult.token;
    const newRefreshToken = newRefreshTokenResult.token;

    // Update session with new tokens and maintain device fingerprint
    await SessionService.updateSession(session.id, {
      token_hash: crypto.createHash("sha256").update(newAccessToken).digest("hex"),
      refresh_token_hash: crypto.createHash("sha256").update(newRefreshToken).digest("hex"),
      device_fingerprint: currentFingerprint, // Update device fingerprint
      last_activity: new Date(),
      expires_at: new Date(Date.now() + 8 * 60 * 60 * 1000),
    });

    // Set new tokens as cookies for seamless frontend experience
    const isProduction = process.env.NODE_ENV === "production";
    const cookieDomain = process.env.COOKIE_DOMAIN;

    const cookieOptions = {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? "strict" : "lax",
      path: "/",
      maxAge: 8 * 60 * 60 * 1000, // 8 hours for access token (align with JWT exp)
      ...(isProduction && cookieDomain ? { domain: cookieDomain } : {}),
    };

    const refreshCookieOptions = {
      ...cookieOptions,
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days for refresh token
    };

    (res as any).cookie("accessToken", newAccessToken, cookieOptions);
    (res as any).cookie("refreshToken", newRefreshToken, refreshCookieOptions);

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
    logger.info(`[GETME] /api/auth/me called - starting validation`);
    
    if (!(req as any).user) {
      logger.warn(`[GETME REJECT] No user in request`);
      throw new AuthenticationError("Not authenticated");
    }

    logger.info(`[GETME] User found in request:`, {
      userId: (req as any).user?.id,
      username: (req as any).user?.username
    });

    // Strict session validation: ensure current session is active and not expired
    try {
      const currentSessionId: string | undefined = (req as any).authSession?.id;
      const tokenHash: string | undefined = (req as any).tokenHash;
      
      logger.info(`[GETME] Starting strict session validation:`, {
        hasSessionId: !!currentSessionId,
        sessionId: currentSessionId,
        hasTokenHash: !!tokenHash,
        tokenHashPrefix: tokenHash?.substring(0, 8)
      });
      
      if (currentSessionId) {
        logger.info(`[GETME] Fetching session ${currentSessionId} from database...`);
        const session = await (Session as any).findByPk(currentSessionId, {
          attributes: ["id", "is_active", "expires_at", "token_hash", "user_id"],
        });
        
        logger.info(`[GETME] Database session result:`, {
          found: !!session,
          sessionId: session?.id,
          isActive: session?.is_active,
          expiresAt: session?.expires_at,
          tokenHashMatch: tokenHash && session?.token_hash ? tokenHash === session.token_hash : 'N/A'
        });
        
        if (!session || session.is_active !== true || (session.expires_at && new Date(session.expires_at) <= new Date())) {
          logger.warn(`[GETME REJECT] Session validation failed:`, {
            sessionExists: !!session,
            isActive: session?.is_active,
            isExpired: session?.expires_at ? new Date(session.expires_at) <= new Date() : false
          });
          throw new AuthenticationError("Invalid or expired session");
        }
        if (tokenHash && session.token_hash && session.token_hash !== tokenHash) {
          logger.warn(`[GETME REJECT] Token hash mismatch`);
          throw new AuthenticationError("Session token mismatch");
        }
        
        logger.info(`[GETME ACCEPT] Session ${currentSessionId} validated successfully`);
      } else if (tokenHash) {
        logger.info(`[GETME] No sessionId, looking up session by token hash...`);
        const sessionByHash = await (Session as any).findOne({
          where: { token_hash: tokenHash, is_active: true, expires_at: { [Op.gt]: new Date() } },
          attributes: ["id"],
        });
        
        logger.info(`[GETME] Token hash lookup result:`, {
          found: !!sessionByHash,
          sessionId: sessionByHash?.id
        });
        
        if (!sessionByHash) {
          logger.warn(`[GETME REJECT] No active session found for token hash`);
          throw new AuthenticationError("Invalid or expired session");
        }
        
        logger.info(`[GETME ACCEPT] Session validated by token hash`);
      }
    } catch (sessErr) {
      logger.error(`[GETME ERROR] Session validation error:`, sessErr);
      throw sessErr;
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
    const deviceInfo = generateDeviceFingerprint(req);
    const authResult = await SessionService.verifyAuthToken(token, {
      deviceFingerprint: deviceInfo.fingerprint,
    });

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
 * Lightweight session validation (no DB session lookup)
 * Used by Next.js middleware for quick redirects based on JWT only
 */
export const validateSessionLight = async (req: Request, res: Response) => {
  try {
    const { extractHttpToken } = await import("../utils/tokenExtractor.js");
    // Session-aware validation: verify against DB/cache and device fingerprint
    const extracted = extractHttpToken(req as any);
    const token = extracted.token;
    if (!token) {
      return (res as any).status(200).json({ success: false });
    }

    // Generate device fingerprint to enforce device-bound sessions
    const deviceInfo = generateDeviceFingerprint(req);
    const authResult = await SessionService.verifyAuthToken(token, {
      deviceFingerprint: deviceInfo.fingerprint,
    });

    if (!authResult?.valid) {
      return (res as any).status(200).json({ success: false });
    }

    return (res as any).status(200).json({
      success: true,
      data: { userId: authResult.userId, role: authResult.role },
    });
  } catch (error) {
    return (res as any).status(200).json({ success: false });
  }
};
