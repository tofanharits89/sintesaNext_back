import type { Request } from "express";
import { SessionService } from "../services/session.service.js";
import { sessionCache, authCache } from "../../../services/redisCache.js";
import { generateAccessToken, generateRefreshToken } from "../../../utils/jwt.js";
import { getSessionConfigForRole, sessionConfig } from "../../../config/sessionConfig.js";
import bcrypt from "bcryptjs";
import logger from "../../../config/logger.js";
import crypto from "crypto";
import { User, Session } from "../../../models/index.js";
import {
  ValidationError,
  AuthenticationError,
  RateLimitError,
} from "../../../utils/standardErrors.js";
import { LoginHistoryService } from "../services/login-history.service.js";
import { getSocketInstance } from "../../../socket/socket.handlers.js";
import { comparePassword } from "../../../utils/password.js";
import { mapUserFieldsToFrontend } from "../../../utils/fieldMapper.js";
import { SessionLockManager } from "../../../services/sessionLock.js";
// Device fingerprint functionality has been removed

interface LoginInput {
  username: string;
  password: string;
  captcha?: string;
  expectedCaptcha?: string;
  rememberMe?: boolean;
}

interface LoginResult {
  user: any;
  sessionId: string;
  accessToken: string;
  refreshToken: string;
}

export class LoginHandler {
  /**
   * Validate login input
   */
  static validateInput(input: LoginInput): void {
    if (!input.username || !input.password) {
      throw new ValidationError("Username and password are required", {
        field: !input.username ? "username" : "password",
      } as any);
    }

    if (input.expectedCaptcha && input.captcha !== input.expectedCaptcha) {
      throw new ValidationError("Invalid captcha", { field: "captcha" } as any);
    }
  }

  /**
   * Find and validate user
   */
  static async findAndValidateUser(username: string): Promise<any> {
    const user = await (User as any).findOne({ where: { username } });

    if (!user) {
      logger.warn(`Login attempt failed: User not found - ${username}`);
      throw new AuthenticationError("Invalid username or password");
    }

    if (user.status !== "active") {
      logger.warn(`Login attempt failed: User disabled - ${username}`);
      throw new AuthenticationError("Your account has been disabled");
    }

    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      const retryAfterMs = new Date(user.locked_until).getTime() - Date.now();
      logger.warn(`Login attempt blocked: Account locked - ${username}`);
      throw new RateLimitError("Too many failed attempts. Please try again later.", {
        retryAfter: Math.ceil(retryAfterMs / 1000),
      });
    }

    return user;
  }

  /**
   * Verify password and handle failed attempts
   */
  static async verifyPassword(user: any, password: string): Promise<void> {
    const isPasswordValid = await comparePassword(password, user.password);

    if (!isPasswordValid) {
      await this.handleFailedLogin(user);
      throw new AuthenticationError("Invalid username or password");
    }
  }

  /**
   * Handle failed login attempt with lockout logic
   */
  static async handleFailedLogin(user: any): Promise<void> {
    const attempts = (user.login_attempts || 0) + 1;
    const updates: any = { login_attempts: attempts };

    const {
      LOCKOUT_START_ATTEMPTS,
      LOCKOUT_BASE_MINUTES,
      LOCKOUT_MULTIPLIER,
      LOCKOUT_MAX_MINUTES,
    } = await import("../../../config/auth.js");

    if (attempts > LOCKOUT_START_ATTEMPTS) {
      const exponent = Math.max(0, attempts - LOCKOUT_START_ATTEMPTS);
      const backoffMinutes = Math.min(
        LOCKOUT_MAX_MINUTES,
        LOCKOUT_BASE_MINUTES * Math.pow(LOCKOUT_MULTIPLIER, exponent),
      );
      const lockedUntil = new Date(Date.now() + backoffMinutes * 60 * 1000);
      updates.locked_until = lockedUntil;
    }

    await user.update(updates);

    logger.warn(
      `Login attempt failed: Invalid password - ${user.username} (attempts=${attempts})`,
    );

    if (updates.locked_until) {
      const retryAfter = Math.ceil((updates.locked_until.getTime() - Date.now()) / 1000);
      throw new RateLimitError("Too many failed attempts. Please try again later.", {
        retryAfter,
      });
    }
  }

  /**
   * Create new session atomically
   */
  static async createSession(
    user: any,
    req: Request,
    rememberMe: boolean,
  ): Promise<{ session: any; accessToken: string; refreshToken: string }> {
    // Create a user-specific lock to prevent race conditions with session validation
    const userLock = SessionLockManager.createUserLock(user.id, 30000); // 30 second lock
    
    return SessionLockManager.withLockTimeout(userLock, async () => {
      const sequelize = await import("../../../config/sequelize.js");
      const transaction = await sequelize.default.transaction();

      try {
        logger.info(`[Login] Starting ATOMIC session transaction for user: ${user.username} (with lock)`);

        // Invalidate existing sessions
        const existingSessions = await (Session as any).findAll({
          where: { user_id: user.id, is_active: true },
          attributes: ["id", "token_hash", "refresh_token_hash", "user_agent", "ip_address"],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        if (existingSessions.length > 0) {
          await (Session as any).update(
            { is_active: false },
            { where: { id: existingSessions.map((s: any) => s.id) }, transaction },
          );
          logger.info(`[Login] Invalidated ${existingSessions.length} existing sessions atomically`);
        }

      // Generate tokens
      const tokenPayload = {
        id: user.id,
        userId: user.id,
        username: user.username,
        role: user.role,
      };

      const tokenOptions = { rememberMe };
      const accessTokenResult = await generateAccessToken(tokenPayload as any, tokenOptions);
      const refreshTokenResult = await generateRefreshToken(tokenPayload as any, tokenOptions);

      // Create new session
      const roleConfig = getSessionConfigForRole(user.role);
      const absoluteTimeout =
        rememberMe && sessionConfig.rememberMe.enabled
          ? sessionConfig.rememberMe.absoluteSessionTimeout
          : roleConfig.absoluteSessionTimeout;
      const expiresAt = new Date(Date.now() + absoluteTimeout * 1000);

      const xffHeader = (req.headers as any)["x-forwarded-for"] as string | string[] | undefined;
      const sessionIp = Array.isArray(xffHeader)
        ? xffHeader[0]
        : typeof xffHeader === "string"
          ? xffHeader.split(",")[0].trim()
          : (req as any).ip;

      const newSession = await (Session as any).create(
        {
          user_id: user.id,
          token_hash: crypto.createHash("sha256").update(accessTokenResult.token).digest("hex"),
          refresh_token_hash: crypto
            .createHash("sha256")
            .update(refreshTokenResult.token)
            .digest("hex"),
          user_agent: (req.headers as any)["user-agent"] as string,
          ip_address: sessionIp || (req as any).ip,
          expires_at: expiresAt,
          is_active: true,
          device_fingerprint: null,
          created_at: new Date(),
          last_activity: new Date(),
        },
        { transaction },
      );

      await transaction.commit();
      
      const tokenHash = crypto.createHash("sha256").update(accessTokenResult.token).digest("hex");
      
      logger.info(
        `[Login] ========== SESSION CREATED SUCCESSFULLY ==========`,
        {
          sessionId: newSession.id,
          userId: user.id,
          username: user.username,
          isActive: newSession.is_active,
          expiresAt: newSession.expires_at,
          tokenHash: tokenHash.substring(0, 12) + '...',
          deviceFingerprint: null,
          timestamp: new Date().toISOString(),
        }
      );

      // Verify session was actually created in DB
      const verifySession = await (Session as any).findByPk(newSession.id, {
        attributes: ["id", "is_active", "user_id", "token_hash"],
      });
      
      logger.info(`[Login] Session verification in DB:`, {
        found: !!verifySession,
        sessionId: verifySession?.id,
        isActive: verifySession?.is_active,
        isActiveType: typeof verifySession?.is_active,
        tokenHashMatch: verifySession?.token_hash === tokenHash,
        tokenHashDB: verifySession?.token_hash?.substring(0, 12) + '...',
        tokenHashExpected: tokenHash.substring(0, 12) + '...',
      });

      // Clear cache for invalidated sessions
      await this.clearInvalidatedSessionsCache(user.id, existingSessions);

      return {
        session: newSession,
        accessToken: accessTokenResult.token,
        refreshToken: refreshTokenResult.token,
      };
    } catch (error: any) {
      await transaction.rollback();
      logger.error(`[Login] Transaction failed, rolled back: ${error.message}`);
      throw new AuthenticationError("Login failed due to session management error");
    }
    }, 10000); // 10 second timeout for lock acquisition
  }

  /**
   * Clear cache for invalidated sessions
   */
  static async clearInvalidatedSessionsCache(userId: number, invalidatedSessions: any[]): Promise<void> {
    try {
      logger.info(`[Login] Starting aggressive cache cleanup for user ${userId}`);
      
      // CRITICAL FIX: Clear ALL bypass flags for this user to prevent login interference
      const userBypassKey = `bypass:user:${userId}`;
      sessionCache.del(userBypassKey);
      authCache.del(userBypassKey);

      // Clear all bypass-related cache entries for this user
      const cacheKeys = await Promise.resolve(sessionCache.keys());
      let bypassFlagsCleared = 0;
      let logoutTokensCleared = 0;
      
      for (const key of cacheKeys) {
        // Clear any bypass flags related to this user
        if (key.startsWith("bypass:") && key.includes(String(userId))) {
          sessionCache.del(key);
          authCache.del(key);
          bypassFlagsCleared++;
          logger.debug(`[Login] Cleared bypass flag: ${key}`);
        }
        
        // Clear logout tokens that might interfere with new login
        if (key.startsWith("logout:") && key.includes(String(userId))) {
          sessionCache.del(key);
          authCache.del(key);
          logoutTokensCleared++;
          logger.debug(`[Login] Cleared logout token: ${key}`);
        }
      }

      // Also check auth cache for logout tokens
      const authCacheKeys = await Promise.resolve(authCache.keys());
      for (const key of authCacheKeys) {
        if (key.startsWith("logout:") && key.includes(String(userId))) {
          authCache.del(key);
          sessionCache.del(key);
          logoutTokensCleared++;
          logger.debug(`[Login] Cleared logout token from auth cache: ${key}`);
        }
      }

      // Clear cache for old sessions - but DON'T set new bypass flags
      // The old sessions are already marked as inactive in the database
      for (const oldSession of invalidatedSessions) {
        if (oldSession.token_hash) {
          const keys = SessionService.generateCacheKeys(oldSession.token_hash, undefined, String(userId));
          authCache.del(keys.authKey);
          sessionCache.del(keys.sessionKey);
          
          // IMPORTANT: Also clear any existing bypass flags for old tokens
          const bypassKey = `bypass:token:${oldSession.token_hash}`;
          sessionCache.del(bypassKey);
          authCache.del(bypassKey);
        }
        
        if (oldSession.refresh_token_hash) {
          const refreshKeys = SessionService.generateCacheKeys(undefined, oldSession.refresh_token_hash, String(userId));
          sessionCache.del(refreshKeys.refreshKey);
        }
      }

      logger.info(`[Login] Cache cleanup completed for user ${userId}`, {
        oldSessionsCleared: invalidatedSessions.length,
        bypassFlagsCleared,
        logoutTokensCleared,
      });
    } catch (cacheError: any) {
      logger.warn(`[Login] Cache operations failed (non-critical): ${cacheError.message}`);
    }
  }

  /**
   * Send notifications and record history (async)
   */
  static notifyAndRecordLogin(user: any, req: Request, sessionId: string): void {
    // Socket notification
    setImmediate(() => {
      try {
        const io = getSocketInstance();
        if (io) {
          io.to(`user:${user.id}`).emit("session:expired", {
            reason: "NEW_LOGIN",
            message: "Your session has expired due to a new login from another device",
            timestamp: new Date().toISOString(),
            deviceFingerprint: null,
          });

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
        }
      } catch (socketError: any) {
        logger.warn(`[Login] Socket notification failed: ${socketError.message}`);
      }
    });

    // Login history
    setImmediate(async () => {
      try {
        const xff = (req.headers as any)["x-forwarded-for"] as string | string[] | undefined;
        const clientIp = Array.isArray(xff)
          ? xff[0]
          : typeof xff === "string"
            ? xff.split(",")[0].trim()
            : (req as any).ip;
        await LoginHistoryService.recordLogin(
          user.id,
          clientIp || (req as any).ip,
          (req.headers as any)["user-agent"] as string,
        );
      } catch (historyError: any) {
        logger.error(`Failed to record login history: ${historyError.message}`);
      }
    });

    // Pre-populate cache
    setImmediate(async () => {
      try {
        await SessionService.resetAuthenticationState(user.id, sessionId);
      } catch (cacheError: any) {
        logger.warn(`Failed to pre-populate cache: ${cacheError.message}`);
      }
    });
  }

  /**
   * Main login handler
   */
  static async handle(input: LoginInput, req: Request): Promise<LoginResult> {
    this.validateInput(input);

    const user = await this.findAndValidateUser(input.username);
    await this.verifyPassword(user, input.password);

    // CRITICAL FIX: Clear any logout tokens for this user BEFORE creating new session
    // This prevents the auth middleware from rejecting the new session
    try {
      const logoutKeys = await Promise.resolve(sessionCache.keys());
      for (const key of logoutKeys) {
        if (key.startsWith("logout:") && key.includes(String(user.id))) {
          sessionCache.del(key);
          authCache.del(key);
          logger.debug(`[Login] Cleared logout token: ${key}`);
        }
      }
    } catch (logoutClearError: any) {
      logger.warn(`[Login] Failed to clear logout tokens (non-critical): ${logoutClearError.message}`);
    }

    await user.update({
      last_login: new Date(),
      login_attempts: 0,
      locked_until: null,
    });

    const { session, accessToken, refreshToken } = await this.createSession(
      user,
      req,
      input.rememberMe || false,
    );

    this.notifyAndRecordLogin(user, req, session.id);

    const userData = mapUserFieldsToFrontend(
      typeof user.toJSON === "function" ? user.toJSON() : user,
    );

    logger.info(`User logged in successfully: ${input.username} (session: ${session.id})`);

    return {
      user: userData,
      sessionId: session.id,
      accessToken,
      refreshToken,
    };
  }
}
