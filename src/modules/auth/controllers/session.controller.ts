/**
 * Session Controller (single session cookie)
 */

import type { Request, Response } from "express";
import logger from "../../../config/logger.js";
import { AuthenticationError } from "../../../utils/standardErrors.js";
import { sendSuccess } from "../../../utils/responseHelpers.js";
import { CookieManager, COOKIE_NAMES } from "../../../config/cookies.js";
import { clearSessionCSRF } from "../../../utils/csrfUnified.js";
import { destroySessionBySid } from "../../../services/sessionStore.js";
import crypto from "crypto";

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
