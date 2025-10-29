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
import { createSession, destroyUserSession, getSessionTtls } from "../../../services/sessionStore.js";
import { createSessionCSRFToken } from "../../../utils/csrfUnified.js";
import crypto from "crypto";
import { LoginHistoryService } from "../services/login-history.service.js";

export const login = async (req: Request, res: Response) => {
  try {
    const { username, password, rememberMe, captcha, expectedCaptcha } = req.body || {};

    if (!username || !password) {
      throw new ValidationError("Username and password are required");
    }
    if (!captcha || !expectedCaptcha || captcha !== expectedCaptcha) {
      throw new ValidationError("Captcha validation failed");
    }

    const user = await User.findOne({ where: { username, status: "active" } });
    if (!user) throw new AuthenticationError("Invalid credentials");

    const ok = await comparePassword(password, (user as any).password);
    if (!ok) {
      logger.warn(`Failed login attempt for user: ${username} from IP: ${req.ip}`);
      throw new AuthenticationError("Invalid credentials");
    }

    // Enforce single session per user
    await destroyUserSession(user.id);
    const session = await createSession(user.id, user.role, Boolean(rememberMe));

    const { inactivitySeconds } = getSessionTtls(user.role);
    CookieManager.setSessionCookie(res, session.sid, inactivitySeconds);

    // Generate CSRF token bound to sid (hash sid for identifier privacy)
    try {
      const sidHash = crypto.createHash('sha256').update(session.sid).digest('hex');
      const token = await createSessionCSRFToken({ key: `sid:${sidHash}`, type: 'sid', value: sidHash });
      CookieManager.setCSRFToken(res, token);
      CookieManager.clearCSRFSession(res);
    } catch (e) {
      logger.warn(`[LOGIN] CSRF init failed: ${(e as Error).message}`);
    }

    // Fire-and-forge analytics: record login event (non-blocking)
    try {
      const xff = (req.headers as any)["x-forwarded-for"] as string | string[] | undefined;
      const ip = Array.isArray(xff)
        ? xff[0]
        : typeof xff === "string"
          ? xff.split(",")[0].trim()
          : (req as any).ip;
      const ua = (req.headers as any)["user-agent"] as string | undefined;
      void LoginHistoryService.recordLogin(user.id, ip || null, ua || null, null);
    } catch {}

    const userResponse = {
      id: user.id,
      username: user.username,
      name: user.name || user.username,
      email: user.email || `${user.username}@example.com`,
      role: user.role,
      limitKodeBA: (user as any).limit_kode_ba,
      kdkanwil: (user as any).kd_kanwil,
      kdkppn: (user as any).kd_kppn,
      nmkanwil: (user as any).nm_kanwil,
      nmkppn: (user as any).nm_kppn,
      status: user.status,
      createdAt: (user as any).createdAt || (user as any).created_at,
    };

    return sendSuccess(res, { user: userResponse }, "Login successful");
  } catch (error: any) {
    if (error instanceof ValidationError || error instanceof AuthenticationError) {
      throw error;
    }
    logger.error("Login failed:", error);
    throw new AuthenticationError("Login failed");
  }
};
