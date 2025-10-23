/**
 * Simplified Authentication Controller
 * Uses new HTTP-only cookie system with clean architecture
 * Essential auth endpoints with minimal complexity
 */

import type { Request, Response } from "express";
import { Op } from "sequelize";
import logger from "../../../config/logger.js";
import { AuthenticationError, ValidationError } from "../../../utils/standardErrors.js";
import { sendSuccess } from "../../../utils/responseHelpers.js";
import { generateTokens, verifyRefreshToken, JWTError } from "../../../utils/jwt.js";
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
  generateCSRFResponse,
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

    // Validate captcha (non-breaking - allow if captcha fields are missing)
    if (captcha !== undefined && expectedCaptcha !== undefined) {
      if (captcha !== expectedCaptcha) {
        logger.warn(`Invalid captcha for user: ${username} from IP: ${req.ip}`);
        throw new ValidationError("Captcha tidak valid");
      }
    }

    // Find user and verify password
    const user = await User.findOne({
      where: { username, status: "active" },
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

    // CRITICAL: Invalidate old sessions BEFORE creating new one (single session enforcement)
    const singleSessionEnabled = process.env.AUTH_SINGLE_SESSION === "1";
    const blockConcurrentLogin = process.env.AUTH_BLOCK_CONCURRENT_LOGIN === "1";
    let previousTokenHash: string | null = null;
    
    if (singleSessionEnabled) {
      try {
        // Read current session mapping (sessionCache already adds 'session:' prefix)
        const existing = await sessionCache.get(`user_session:${user.id}`);
        logger.info(`[Single Session Debug] Existing session for user ${user.id}: ${existing ? existing.slice(0, 12) + '...' : 'none'}`);
        
        if (typeof existing === "string" && existing.length === 64) {
          // Optional: strict mode - block second login
          if (blockConcurrentLogin) {
            logger.warn(`[Single Session] Blocked concurrent login attempt for user ${user.id}`);
            throw new AuthenticationError("Another session is already active. Please logout from other device first.");
          }
          
          previousTokenHash = existing;
          
          // Immediately invalidate old token AND refresh mappings to prevent race condition
          // Use cache.del directly to avoid double prefixing
          const { cache } = await import("../../../services/cache.js");
          const [deletedAccess, deletedRefresh] = await Promise.all([
            cache.del(`session:token_active:${previousTokenHash}`),
            cache.del(`session:user_refresh:${user.id}`), // CRITICAL: Also invalidate refresh token
          ]);
          logger.info(`[Single Session] Pre-invalidated old tokens for user ${user.id}, access: ${deletedAccess}, refresh: ${deletedRefresh}`);
          
          // Proactive DB cleanup: mark old sessions inactive
          try {
            const { Session } = await import("../../../models/index.js");
            const deactivated = await Session.update(
              { is_active: false },
              {
                where: {
                  user_id: user.id,
                  is_active: true,
                  token_hash: previousTokenHash,
                },
              },
            );
            if (deactivated[0] > 0) {
              logger.info(`[Single Session] Marked ${deactivated[0]} old session(s) inactive in DB for user ${user.id}`);
            }
          } catch (dbErr: any) {
            logger.warn(`[Single Session] Failed to cleanup old session in DB: ${dbErr.message}`);
          }
        } else {
          logger.info(`[Single Session] No existing session to invalidate for user ${user.id}`);
        }
      } catch (cacheReadErr: any) {
        if (cacheReadErr instanceof AuthenticationError) {
          throw cacheReadErr;
        }
        logger.warn(
          `[Single Session] Failed to pre-invalidate session for ${user.id}: ${cacheReadErr.message}`,
        );
      }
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

      const roleConfig = getSessionConfig(user.role, rememberMe);
      const absoluteTimeout = rememberMe
        ? roleConfig.absoluteSessionTimeout * 2 // Double timeout for remember me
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

      // Record login history
      try {
        logger.info(
          `[LoginHistory] Attempting to record login history for user: ${user.id}, IP: ${sessionIp || req.ip}`,
        );
        const result = await LoginHistoryService.recordLogin(
          user.id,
          sessionIp || req.ip,
          req.headers["user-agent"],
        );
        logger.info(
          `[LoginHistory] ✅ Login history recorded successfully for user: ${user.id}, record ID: ${result.id}`,
        );
      } catch (error: any) {
        logger.error(
          `[LoginHistory] ❌ Failed to record login history for user ${user.id}:`,
          error,
        );
        logger.error(`[LoginHistory] Error details:`, {
          userId: user.id,
          sessionIp: sessionIp || req.ip,
          userAgent: req.headers["user-agent"],
          errorMessage: error.message,
          errorStack: error.stack,
        });
        // Don't fail login if history recording fails
      }

      // Set active session mapping in cache for single-session enforcement (no DB read on requests)
      // CRITICAL: These cache writes MUST complete before sending response to prevent race conditions
      try {
        // Log cache write configuration
        logger.info(`[Login Cache Setup] userId=${user.id}, tokenHash=${tokenHash.slice(0,12)}..., ttl=${roleConfig.accessTokenTTL}s`);
        
        // Use Promise.all to ensure all cache writes complete atomically
        await Promise.all([
          sessionCache.set(`user_session:${user.id}`, tokenHash, roleConfig.accessTokenTTL),
          sessionCache.set(
            `user_refresh:${user.id}`,
            refreshTokenHash,
            roleConfig.refreshTokenTTL,
          ),
          sessionCache.set(`token_active:${tokenHash}`, user.id, roleConfig.accessTokenTTL),
        ]);

        // Double-check old token is deleted (already done pre-login, but ensure cleanup)
        if (previousTokenHash && previousTokenHash !== tokenHash) {
          const { cache } = await import("../../../services/cache.js");
          await cache.del(`session:token_active:${previousTokenHash}`);
        }
        
        logger.info(`✅ Session cache entries created for user ${user.id}`);
        
        // Verify cache entries are readable (prevents race conditions)
        const verifyUserSession = await sessionCache.get(`user_session:${user.id}`);
        const verifyTokenActive = await sessionCache.get(`token_active:${tokenHash}`);
        
        if (verifyUserSession !== tokenHash || verifyTokenActive !== String(user.id)) {
          logger.error(`❌ Cache verification failed for user ${user.id}: userSession=${verifyUserSession?.slice(0,12)}, tokenActive=${verifyTokenActive}, expected_id=${user.id}`);
          throw new AuthenticationError("Session cache verification failed");
        }
        
        logger.info(`✅ Session cache verified for user ${user.id}: userSession=${verifyUserSession.slice(0,12)}..., tokenActive=${verifyTokenActive}`);

        // Single-session: proactively disconnect any existing sockets for this user
        // This ensures the older device receives a session:expired event and is force-disconnected
        if (singleSessionEnabled) {
          try {
            await SocketManager.disconnectUserSockets(user.id, "LOGGED_IN_ELSEWHERE");
            logger.info(`[Single Session] Triggered socket disconnects for user ${user.id}`);
          } catch (sockErr: any) {
            logger.warn(`[Single Session] Socket disconnect failed for user ${user.id}: ${sockErr.message}`);
          }
        }
      } catch (cacheErr: any) {
        logger.error(`❌ CRITICAL: Failed to set user_session mapping for ${user.id}: ${cacheErr.message}`);
        // IMPORTANT: Fail the login if cache writes fail to prevent session mismatch
        throw new AuthenticationError("Login failed due to session cache error");
      }
    } catch (error: any) {
      logger.error(`Failed to create session: ${error.message}`);
      throw new AuthenticationError("Login failed due to session management error");
    }

    // Set HTTP-only cookies
    CookieManager.setAuthCookies(res, accessToken.token, refreshToken.token);

    // Generate CSRF token tied to the session token hash
    const anonymousCsrfId = req.cookies?.[COOKIE_NAMES.CSRF_SESSION];
    if (typeof anonymousCsrfId === "string" && anonymousCsrfId.length > 0) {
      try {
        await clearSessionCSRF(createAnonymousIdentifier(anonymousCsrfId));
      } catch (csrfAnonClearErr: any) {
        logger.warn(
          `Failed to clear anonymous CSRF token during login for user ${user.id}: ${csrfAnonClearErr.message}`,
        );
      }
    }

    const csrfIdentifier = createTokenIdentifier(tokenHash);
    const csrfToken = await createSessionCSRFToken(csrfIdentifier);
    CookieManager.setCSRFToken(res, csrfToken);
    CookieManager.clearCSRFSession(res);

    if (previousTokenHash && previousTokenHash !== tokenHash) {
      try {
        await clearSessionCSRF(createTokenIdentifier(previousTokenHash));
      } catch (csrfClearErr: any) {
        logger.warn(
          `Failed to clear previous CSRF token for user ${user.id}: ${csrfClearErr.message}`,
        );
      }
    }

    logger.info(`Login successful for user: ${username}`);

    // Reduce PII in logs; keep minimal context at debug level
    logger.debug("Login user", { userId: user.id, role: user.role });

    const userResponse = {
      id: user.id,
      username: user.username,
      name: user.name || user.username, // Fallback to username if name is null
      email: user.email || `${user.username}@example.com`, // Fallback email if null
      role: user.role,
      limitKodeBA: user.limit_kode_ba,
      kdkanwil: user.kd_kanwil,
      kdkppn: user.kd_kppn,
      nmkanwil: user.nm_kanwil,
      nmkppn: user.nm_kppn,
      status: user.status,
      createdAt: (user as any).createdAt || (user as any).created_at,
    };

    logger.debug("Login response built", { userId: user.id, role: user.role });

    // Optional: notify admin rooms about login without blocking response
    try {
      const { getSocketInstance } = await import("../../../socket/index.js");
      const io = getSocketInstance?.();
      if (io) {
        const xff = (req.headers["x-forwarded-for"] as string) || "";
        const location = (Array.isArray(xff) ? xff[0] : xff.split(",")[0]) || req.ip;
        io.to("role:super_admin").to("role:co_admin").emit("user:login", {
          user: userResponse,
          loginAt: new Date().toISOString(),
          location,
        });
      }
    } catch (e) {
      logger.debug("Login socket notify skipped:", (e as any)?.message);
    }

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
              is_active: true,
            },
          },
        );

        if (deactivatedCount[0] > 0) {
          logger.info(
            `Session invalidated for user: ${userId}, sessions deactivated: ${deactivatedCount[0]}`,
          );
        } else {
          logger.warn(
            `No active session found for token during logout: ${token.substring(0, 12)}...`,
          );
        }
      } catch (error: any) {
        logger.error(`Failed to invalidate session: ${error.message}`);
        // Continue with logout even if session invalidation fails
      }
    }

    // Clear HTTP-only cookies
    CookieManager.clearAuthCookies(res);

    // Clear stored CSRF tokens
    if (typeof token === "string" && token.length === 64) {
      try {
        await clearSessionCSRF(createTokenIdentifier(token));
      } catch (csrfErr: any) {
        logger.warn(
          `Failed to clear CSRF token for session hash ${token.slice(0, 12)}...: ${csrfErr.message}`,
        );
      }
    }

    const anonymousCsrfId = req.cookies?.[COOKIE_NAMES.CSRF_SESSION];
    if (typeof anonymousCsrfId === "string" && anonymousCsrfId.length > 0) {
      try {
        await clearSessionCSRF(createAnonymousIdentifier(anonymousCsrfId));
      } catch (csrfAnonErr: any) {
        logger.warn(`Failed to clear anonymous CSRF token: ${csrfAnonErr.message}`);
      }
    }

    let currentSessionHash: string | null = null;
    if (userId) {
      try {
        const sessionValue = await sessionCache.get(`user_session:${userId}`);
        if (typeof sessionValue === "string" && sessionValue.length === 64) {
          currentSessionHash = sessionValue;
        }
      } catch (e: any) {
        logger.warn(`Failed to read current session mapping for ${userId}: ${e.message}`);
      }
    }

    const isCurrentSession = Boolean(currentSessionHash && token && currentSessionHash === token);

    // Clear active session mapping only if this request represents the current session
    if (userId) {
      if (isCurrentSession) {
        try {
          await sessionCache.del(`user_session:${userId}`);
          await sessionCache.del(`user_refresh:${userId}`);
        } catch (e: any) {
          logger.warn(`Failed to clear user_session mapping for ${userId}: ${e.message}`);
        }
      } else {
        logger.debug(
          `Logout request from non-current session ignored for cache clear (user=${userId})`,
        );
      }
    }

    if (typeof token === "string" && token.length === 64) {
      try {
        await sessionCache.del(`token_active:${token}`);
      } catch (e: any) {
        logger.warn(`Failed to clear token_active mapping: ${e.message}`);
      }
    }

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
      where: { id: payload.userId, status: "active" },
    });

    if (!user) {
      throw new AuthenticationError("Invalid session");
    }

    const refreshHashRaw = crypto.createHash("sha256").update(refreshToken).digest("hex");

    // CRITICAL: Pre-invalidate old access token to prevent race condition during refresh
    let previousAccessHash: string | null = null;
    try {
      const existingAccess = await sessionCache.get(`user_session:${user.id}`);
      if (typeof existingAccess === "string" && existingAccess.length === 64) {
        previousAccessHash = existingAccess;
        // Immediately invalidate old token mapping before creating new one
        const { cache } = await import("../../../services/cache.js");
        await cache.del(`session:token_active:${previousAccessHash}`);
        logger.debug(`[Auth Refresh] Pre-invalidated old access token for user ${user.id}`);
      }
    } catch (cacheErr: any) {
      logger.warn(
        `[Auth Refresh] Failed to pre-invalidate access mapping for user ${user.id}: ${cacheErr.message}`,
      );
    }

    // Verify refresh token - use DB fallback if cache is missing (CRITICAL FIX)
    try {
      const currentRefresh = await sessionCache.get(`user_refresh:${user.id}`);
      
      if (!currentRefresh || currentRefresh !== refreshHashRaw) {
        logger.info(
          `[Auth Refresh] Refresh cache missing/mismatch for user ${user.id}: expected=${(currentRefresh || "null").toString().slice(0, 12)}..., got=${refreshHashRaw.slice(0, 12)}..., checking DB fallback`,
        );
        
        // Cache missing or mismatched - check DB as fallback to prevent premature logout
        const { Session } = await import("../../../models/index.js");
        const dbSession = await Session.findOne({
          where: {
            refresh_token_hash: refreshHashRaw,
            user_id: user.id,
            is_active: true,
          },
        });
        
        if (!dbSession) {
          logger.warn(`[Auth Refresh] No valid refresh session in DB for user ${user.id}`);
          throw new AuthenticationError("Session invalidated");
        }
        
        // Valid session found in DB - recreate cache mapping to restore state
        const { getSessionConfig } = await import("../../../config/sessionConfig.js");
        const roleConfig = getSessionConfig(user.role);
        await sessionCache.set(`user_refresh:${user.id}`, refreshHashRaw, roleConfig.refreshTokenTTL);
        
        logger.info(`[Auth Refresh] ✅ Recreated refresh cache mapping for user ${user.id} from DB`);
      }
    } catch (cacheErr: any) {
      if (cacheErr instanceof AuthenticationError) {
        throw cacheErr;
      }
      logger.error(`[Auth Refresh] Refresh validation error for user ${user.id}:`, cacheErr);
      throw new AuthenticationError("Session validation failed");
    }

    const { Session } = await import("../../../models/index.js");
    const { sha256Hex } = await import("../../../utils/tokenHash.js");
    let activeSessionRecord: any = null;

    // SECURITY: Validate refresh token against stored session
    try {
      const refreshHash = sha256Hex(refreshToken);
      activeSessionRecord = await Session.findOne({
        where: {
          refresh_token_hash: refreshHash,
          user_id: user.id,
          is_active: true,
        },
      });

      if (!activeSessionRecord) {
        logger.warn(`Invalid refresh token used for user ${user.id}`);
        throw new AuthenticationError("Invalid session");
      }

      // STRICT ENFORCEMENT: absolute timeout and inactivity for refresh flow
      try {
        const now = new Date();
        const expiresAt: Date | null = (activeSessionRecord as any).expires_at
          ? new Date((activeSessionRecord as any).expires_at)
          : null;

        // Absolute timeout: never allow refresh beyond DB expires_at
        if (expiresAt && expiresAt.getTime() <= now.getTime()) {
          await Session.update({ is_active: false }, { where: { id: (activeSessionRecord as any).id } });
          await Promise.all([
            sessionCache.del(`user_session:${user.id}`),
            sessionCache.del(`user_refresh:${user.id}`),
          ]).catch(() => {});
          logger.info(`[Auth Refresh] Blocked by absolute timeout for user ${user.id}`);
          throw new AuthenticationError("Session expired");
        }

        // Inactivity timeout: block refresh if last_activity exceeded role threshold
        const { getSessionConfig } = await import("../../../config/sessionConfig.js");
        const roleConfig = getSessionConfig(user.role);
        const lastActivityRaw = (activeSessionRecord as any).last_activity
          ? new Date((activeSessionRecord as any).last_activity)
          : null;
        const inactiveMs = lastActivityRaw ? now.getTime() - lastActivityRaw.getTime() : Number.POSITIVE_INFINITY;
        if (inactiveMs >= roleConfig.inactivityTimeout * 1000) {
          await Session.update({ is_active: false }, { where: { id: (activeSessionRecord as any).id } });
          await Promise.all([
            sessionCache.del(`user_session:${user.id}`),
            sessionCache.del(`user_refresh:${user.id}`),
          ]).catch(() => {});
          logger.info(
            `[Auth Refresh] Blocked by inactivity (${Math.floor(inactiveMs/1000)}s >= ${roleConfig.inactivityTimeout}s) for user ${user.id}`,
          );
          throw new AuthenticationError("Session expired due to inactivity");
        }
      } catch (enfErr) {
        if (enfErr instanceof AuthenticationError) throw enfErr;
        logger.warn(`[Auth Refresh] Enforcement check failed for user ${user.id}: ${(enfErr as any)?.message}`);
        throw new AuthenticationError("Session validation failed");
      }
    } catch (sessionError: any) {
      logger.error(`Session validation failed during refresh: ${sessionError.message}`);
      throw new AuthenticationError("Session validation failed");
    }

    if (!activeSessionRecord) {
      throw new AuthenticationError("Session validation failed");
    }

    const { accessToken, refreshToken: rotatedRefreshToken } = await generateTokens({
      id: user.id,
      username: user.username,
      role: user.role,
    });

    const newAccessHash = crypto.createHash("sha256").update(accessToken.token).digest("hex");
    const newRefreshHash = crypto
      .createHash("sha256")
      .update(rotatedRefreshToken.token)
      .digest("hex");

    try {
      await Session.update(
        {
          token_hash: newAccessHash,
          refresh_token_hash: newRefreshHash,
          last_activity: new Date(),
        },
        { where: { id: activeSessionRecord.id } },
      );
    } catch (updateErr: any) {
      logger.error(
        `Failed to update session during refresh for user ${user.id}: ${updateErr.message}`,
      );
      throw new AuthenticationError("Session update failed");
    }

    logger.info(`Token refreshed for user: ${user.username}`);

    try {
      const { getSessionConfig } = await import("../../../config/sessionConfig.js");
      const roleConfig = getSessionConfig(user.role);

      // CRITICAL: Ensure all cache writes complete atomically before responding
      await Promise.all([
        sessionCache.set(`user_session:${user.id}`, newAccessHash, roleConfig.accessTokenTTL),
        sessionCache.set(`user_refresh:${user.id}`, newRefreshHash, roleConfig.refreshTokenTTL),
        sessionCache.set(`token_active:${newAccessHash}`, user.id, roleConfig.accessTokenTTL),
      ]);

      // Verify cache entries are readable
      const verifyUserSession = await sessionCache.get(`user_session:${user.id}`);
      const verifyTokenActive = await sessionCache.get(`token_active:${newAccessHash}`);
      
      if (verifyUserSession !== newAccessHash || verifyTokenActive !== user.id) {
        logger.error(`❌ Cache verification failed during refresh for user ${user.id}`);
        throw new AuthenticationError("Session cache verification failed");
      }

      // Double-check old token cleanup (already done pre-refresh, but ensure)
      if (previousAccessHash && previousAccessHash !== newAccessHash) {
        const { cache } = await import("../../../services/cache.js");
        await cache.del(`session:token_active:${previousAccessHash}`);
        try {
          await clearSessionCSRF(createTokenIdentifier(previousAccessHash));
        } catch (csrfClearErr: any) {
          logger.debug(
            `Failed to clear previous CSRF token for user ${user.id}: ${csrfClearErr.message}`,
          );
        }
      }
      
      logger.info(`✅ Token refresh cache verified for user ${user.id}`);
    } catch (e: any) {
      logger.error(`❌ CRITICAL: Failed to update user_session mapping on refresh for ${user.id}: ${e.message}`);
      throw new AuthenticationError("Token refresh cache error");
    }

    CookieManager.setAuthCookies(res, accessToken.token, rotatedRefreshToken.token);

    const anonymousCsrfId = req.cookies?.[COOKIE_NAMES.CSRF_SESSION];
    if (typeof anonymousCsrfId === "string" && anonymousCsrfId.length > 0) {
      try {
        await clearSessionCSRF(createAnonymousIdentifier(anonymousCsrfId));
      } catch (csrfAnonErr: any) {
        logger.debug(`Failed to clear anonymous CSRF token on refresh: ${csrfAnonErr.message}`);
      }
    }

    const csrfIdentifier = createTokenIdentifier(newAccessHash);
    const csrfToken = await createSessionCSRFToken(csrfIdentifier);
    CookieManager.setCSRFToken(res, csrfToken);
    CookieManager.clearCSRFSession(res);

    return sendSuccess(res, { csrfToken }, "Token refreshed successfully");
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

    // Reduce PII in logs; keep minimal context at debug level
    logger.debug("[Profile Debug] user", { userId: userData.id, role: userData.role });

    // Create consistent user response object
    const userResponse = {
      id: userData.id,
      username: userData.username,
      name: userData.name || userData.username, // Fallback to username if name is null
      email: userData.email || `${userData.username}@example.com`, // Fallback email if null
      role: userData.role,
      limitKodeBA: userData.limit_kode_ba,
      kdkanwil: userData.kd_kanwil,
      kdkppn: userData.kd_kppn,
      nmkanwil: userData.nm_kanwil,
      nmkppn: userData.nm_kppn,
      status: userData.status,
      createdAt: (userData as any).createdAt || (userData as any).created_at,
    };

    logger.debug("[Profile Debug] response built", { userId: userData.id, role: userData.role });

    // Return user data wrapped in 'user' property to match login endpoint format
    return sendSuccess(res, { user: userResponse });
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
    const tokenHash = (req as any).tokenHash as string | undefined;

    const includeParam = String(req.query?.include ?? "").toLowerCase();
    const includeUser = includeParam === "user" || includeParam === "1" || includeParam === "true";

    if (!user) {
      return sendSuccess(res, {
        valid: false,
        user: null,
        reason: "No valid session",
      });
    }

    // Cache-first validation using token_active and user_session mappings
    let isValid = false;
    try {
      if (tokenHash) {
        const activeUserId = await sessionCache.get(`token_active:${tokenHash}`);
        const currentMap = await sessionCache.get(`user_session:${user.id}`);
        if (
          activeUserId === String(user.id) &&
          typeof currentMap === "string" &&
          currentMap === tokenHash
        ) {
          isValid = true; // both mappings agree → session active
        }
      }
    } catch (e: any) {
      logger.warn(`Cache validation failed: ${e.message}`);
    }

    // Fallback to database only when cache is inconclusive or mismatched
    if (!isValid && tokenHash) {
      try {
        const { Session } = await import("../../../models/index.js");
        const activeSession = await Session.findOne({
          where: {
            token_hash: tokenHash,
            user_id: user.id,
            is_active: true,
            expires_at: { [Op.gt]: new Date() },
          },
        });

        if (!activeSession) {
          logger.warn(`Session validation failed: No active session found for user ${user.id}`);
          return sendSuccess(res, {
            valid: false,
            user: null,
            reason: "Session has been invalidated",
          });
        }

        // Update last activity only when we had to hit DB (keep light on happy path)
        await import("../../../models/index.js").then(async ({ Session }) => {
          await Session.update({ last_activity: new Date() }, { where: { id: activeSession.id } });
        });

        isValid = true;
      } catch (error: any) {
        logger.error(`Session check failed: ${error.message}`);
        return sendSuccess(res, {
          valid: false,
          user: null,
          reason: "Session validation error",
        });
      }
    }

    if (!isValid) {
      return sendSuccess(res, {
        valid: false,
        user: null,
        reason: "Invalid session",
      });
    }

    // At this point, session is valid. Return lightweight response by default.
    if (!includeUser) {
      return sendSuccess(res, { valid: true });
    }

    // include=user requested → fetch full user fields from DB
    const userData = await User.findByPk(user.id, {
      attributes: { exclude: ["password"] },
    });

    if (!userData || userData.status !== "active") {
      return sendSuccess(res, {
        valid: false,
        user: null,
        reason: "User not found or inactive",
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
      },
    });
  } catch (error: any) {
    logger.error("Session validation failed:", error);
    return sendSuccess(res, {
      valid: false,
      user: null,
      reason: "Validation error",
    });
  }
};

/**
 * Get CSRF token
 * Returns new CSRF token for forms
 */
export const getCSRFToken = async (req: Request, res: Response) => {
  try {
    const { token, expiresIn } = await generateCSRFResponse(req, res);

    return sendSuccess(res, { csrfToken: token, expiresIn });
  } catch (error: any) {
    logger.error("CSRF token generation failed:", error);
    throw new AuthenticationError("Failed to generate CSRF token");
  }
};

/**
 * Debug endpoint: Compare Redis mappings vs DB sessions
 * Admin only - helps diagnose "multiple sessions" confusion
 */
export const debugSessionState = async (req: Request, res: Response) => {
  try {
    const userId = req.query.userId as string | undefined;
    
    if (!userId) {
      throw new ValidationError("userId query parameter required");
    }

    // Get Redis mappings
    let redisUserSession: string | null = null;
    let redisUserRefresh: string | null = null;
    let redisTokenActive: string | null = null;

    try {
      const userSessionValue = await sessionCache.get(`user_session:${userId}`);
      redisUserSession = typeof userSessionValue === "string" ? userSessionValue : null;
      
      const userRefreshValue = await sessionCache.get(`user_refresh:${userId}`);
      redisUserRefresh = typeof userRefreshValue === "string" ? userRefreshValue : null;
      
      if (redisUserSession) {
        const tokenActiveValue = await sessionCache.get(`token_active:${redisUserSession}`);
        redisTokenActive = typeof tokenActiveValue === "string" ? tokenActiveValue : null;
      }
    } catch (cacheErr: any) {
      logger.warn(`Failed to read Redis mappings: ${cacheErr.message}`);
    }

    // Get DB sessions
    const { Session } = await import("../../../models/index.js");
    const dbSessions = await Session.findAll({
      where: { user_id: userId },
      order: [["last_activity", "DESC"]],
      limit: 10,
    });

    const dbSessionsSummary = dbSessions.map((s: any) => ({
      id: s.id,
      tokenHash: s.token_hash ? `${s.token_hash.slice(0, 12)}...` : null,
      refreshHash: s.refresh_token_hash ? `${s.refresh_token_hash.slice(0, 12)}...` : null,
      isActive: s.is_active,
      lastActivity: s.last_activity,
      expiresAt: s.expires_at,
      ipAddress: s.ip_address,
      userAgent: s.user_agent?.slice(0, 50),
    }));

    return sendSuccess(res, {
      userId,
      redis: {
        userSession: redisUserSession ? `${redisUserSession.slice(0, 12)}...` : null,
        userRefresh: redisUserRefresh ? `${redisUserRefresh.slice(0, 12)}...` : null,
        tokenActive: redisTokenActive,
        consistent: redisTokenActive === userId,
      },
      database: {
        totalSessions: dbSessions.length,
        activeSessions: dbSessions.filter((s: any) => s.is_active).length,
        sessions: dbSessionsSummary,
      },
      analysis: {
        redisDbMatch: dbSessions.some((s: any) => 
          s.token_hash === redisUserSession && s.is_active
        ),
        multipleActiveSessions: dbSessions.filter((s: any) => s.is_active).length > 1,
        recommendation: dbSessions.filter((s: any) => s.is_active).length > 1
          ? "Multiple active sessions in DB - consider enabling AUTH_DB_CLEANUP_ON_MISMATCH=1"
          : "Session state looks clean",
      },
    });
  } catch (error: any) {
    if (error instanceof ValidationError) {
      throw error;
    }
    logger.error("Debug session state failed:", error);
    throw new AuthenticationError("Failed to debug session state");
  }
};
