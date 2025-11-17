/**
 * Login Controller (single session cookie)
 */

import type { Request, Response } from "express";
import logger from "../../../config/logger.js";
import { AuthenticationError, ValidationError } from "../../../utils/standardErrors.js";
import { sendSuccess } from "../../../utils/responseHelpers.js";
import { CookieManager, COOKIE_NAMES } from "../../../config/cookies.js";
import { User } from "../../../models/index.js";
import { comparePassword } from "../../../utils/password.js";
import { createSession, destroyUserSession } from "../../../services/infrastructure/session/sessionStore.js";
import { getSessionConfig, getSessionCookieMaxAge } from "../../../config/sessionConfig.js";
import { SocketManager } from "../services/session/socketManager.js";
import { createSessionCSRFToken, getCsrfIdentifierFromRequest } from "../../../utils/csrfSimple.js";
import { cache } from "../../../services/infrastructure/cache/cache.js";
import crypto from "crypto";
import { LoginHistoryService } from "../services/login-history.service.js";
import { LOCKOUT_START_ATTEMPTS, LOCKOUT_BASE_MINUTES, LOCKOUT_MULTIPLIER, LOCKOUT_MAX_MINUTES } from "../../../config/auth.js";
import { createUserResponse } from "../../../utils/authResponses.js";

export const login = async (req: Request, res: Response) => {
  try {
    const { username, password, rememberMe, captcha } = req.body || {};

    if (!username || !password) {
      throw new ValidationError("Username and password are required");
    }

    // Determine client IP once (early, used for captcha and other validations)
    const xff = (req.headers as any)["x-forwarded-for"] as string | string[] | undefined;
    const clientIp = Array.isArray(xff)
      ? xff[0]
      : typeof xff === "string"
        ? xff.split(",")[0].trim()
        : (req as any).ip;

    // Server-side captcha validation tied to CSRF session
    {
      const ident = getCsrfIdentifierFromRequest(req);
      // Use same key format as captcha endpoint
      const key = ident ? `captcha:${ident.key}` : `captcha:default:${clientIp}`;
      const expected = await cache.get(key);
      if (!captcha || !expected || String(captcha) !== String(expected)) {
        logger.warn('[LOGIN] Captcha validation failed', {
          hasIdentifier: !!ident,
          hasCaptcha: !!captcha,
          hasExpected: !!expected,
          key,
          clientIp,
        });
        throw new ValidationError("Captcha validation failed");
      }
      try { await cache.del(key); } catch {}
    }

    const user = await User.findOne({ where: { username, status: "active" } });

    // Check lockout (Redis and DB)
    const uKey = String(username || '').toLowerCase();
    const lockKey = `auth:lock:${uKey}`;
    const lockInfo = await cache.get(lockKey);
    const now = Date.now();

    if (lockInfo && typeof lockInfo === 'object' && Number(lockInfo.lockedUntil) > now) {
      throw new AuthenticationError("Invalid credentials");
    }

    if (user && (user as any).locked_until && new Date((user as any).locked_until).getTime() > now) {
      throw new AuthenticationError("Invalid credentials");
    }
    if (!user) {
      await handleFailedAttempt(uKey, clientIp);
      throw new AuthenticationError("Invalid credentials");
    }

    const ok = await comparePassword(password, (user as any).password);
    if (!ok) {
      logger.warn(`Failed login attempt for user: ${username} from IP: ${clientIp}`);
      await handleFailedAttempt(uKey, clientIp, user as any);
      throw new AuthenticationError("Invalid credentials");
    }

    // Success: reset attempts and DB lock state; enforce single session per user
    try {
      await resetAttempts(uKey);
      await clearLock(uKey);
      // reset DB fields for this user
      try { (user as any).login_attempts = 0; (user as any).locked_until = null; await (user as any).save(); } catch {}
    } catch {}

    // Enforce single session per user
    await destroyUserSession(user.id);

    // Disconnect socket after 3 seconds (gives time to read notification)
    try {
      setTimeout(async () => {
        try {
          await SocketManager.disconnectUserSockets(user.id, "LOGGED_IN_ELSEWHERE");
        } catch (e) {
          logger.warn(`[LOGIN] Socket disconnect failed: ${(e as any)?.message}`);
        }
      }, 3000);
    } catch (e) {
      logger.warn(`[LOGIN] Socket disconnect scheduling failed: ${(e as any)?.message}`);
    }

    const remember = Boolean(rememberMe);
    const session = await createSession(user.id, user.role, remember);

    // Set cookie Max-Age to ABSOLUTE timeout to prevent phantom sessions
    const cfg = getSessionConfig(user.role, remember);
    const cookieMaxAgeSeconds = getSessionCookieMaxAge(cfg);
    CookieManager.setSessionCookie(res, session.sid, cookieMaxAgeSeconds);

    // Generate CSRF token bound to sid (hash sid for identifier privacy)
    let csrfTokenString = null;
    try {
      const sidHash = crypto.createHash('sha256').update(session.sid).digest('hex');
      const { token: csrfToken } = await createSessionCSRFToken({
        key: `sid:${sidHash}`,
        type: 'sid',
        value: sidHash,
        sessionSid: session.sid,
      });
      csrfTokenString = csrfToken;
      CookieManager.setCSRFToken(res, csrfToken);
      CookieManager.clearCSRFSession(res);
    } catch (e) {
      logger.warn(`[LOGIN] CSRF init failed: ${(e as Error).message}`);
    }

    // Fire-and-forge analytics: record login event (non-blocking)
    try {
      const ua = (req.headers as any)["user-agent"] as string | undefined;
      void LoginHistoryService.recordLogin(user.id, clientIp || null, ua || null, null);
    } catch {}

    // Use standardized user response format
    const userResponse = createUserResponse(user);

    // Return CSRF token in both header and response body for backward compatibility
    if (csrfTokenString) {
      res.set('X-CSRF-Token', csrfTokenString);
    }

    return sendSuccess(res, { user: userResponse, csrfToken: csrfTokenString }, "Login successful");
  } catch (error: any) {
    if (error instanceof ValidationError || error instanceof AuthenticationError) {
      throw error;
    }
    logger.error("Login failed:", error);
    throw new AuthenticationError("Login failed");
  }
};

// Helpers for lockout handling
function nextLockDurationMinutes(attempts: number): number {
  if (attempts < LOCKOUT_START_ATTEMPTS) return 0;
  const steps = attempts - LOCKOUT_START_ATTEMPTS;
  const minutes = LOCKOUT_BASE_MINUTES * Math.pow(LOCKOUT_MULTIPLIER, steps);
  return Math.min(minutes, LOCKOUT_MAX_MINUTES);
}

async function handleFailedAttempt(usernameKey: string, ip: string | null | undefined, user?: any) {
  try {
    const perUserKey = `auth:attempts:user:${usernameKey}`;
    const perIpKey = `auth:attempts:userip:${usernameKey}:${ip || 'unknown'}`;

    const current = (await cache.get(perUserKey)) || { count: 0 };
    const count = Number(current.count || 0) + 1;
    await cache.set(perUserKey, { count }, { ttl: 15 * 60 });
    await cache.set(perIpKey, { count: (await getCount(perIpKey)) + 1 }, { ttl: 15 * 60 });

    // Update DB attempt counter when we know the user
    try {
      if (user) {
        const ua = Number((user as any).login_attempts || 0) + 1;
        (user as any).login_attempts = ua;
        await (user as any).save();
      }
    } catch {}

    const lockMins = nextLockDurationMinutes(count);
    if (lockMins > 0) {
      const lockedUntil = Date.now() + lockMins * 60 * 1000;
      const lockKey = `auth:lock:${usernameKey}`;
      await cache.set(lockKey, { lockedUntil }, { ttl: lockMins * 60 });
      // Mirror to DB for known user
      try {
        if (user) {
          (user as any).locked_until = new Date(lockedUntil);
          await (user as any).save();
        }
      } catch {}
    }
  } catch (e) {
    logger.warn("[Lockout] Failed to handle failed attempt:", (e as any)?.message || e);
  }
}

async function getCount(key: string): Promise<number> {
  const v = await cache.get(key);
  return Number(v?.count || 0);
}

async function resetAttempts(usernameKey: string) {
  try {
    const perUserKey = `auth:attempts:user:${usernameKey}`;
    await cache.del(perUserKey);
    const keys = await cache.keys(`auth:attempts:userip:${usernameKey}:*`);
    for (const k of keys) await cache.del(k);
  } catch {}
}

async function clearLock(usernameKey: string) {
  try { await cache.del(`auth:lock:${usernameKey}`); } catch {}
}
