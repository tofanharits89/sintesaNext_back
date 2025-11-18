import type { Request, Response } from "express";
import crypto from "crypto";
import logger from "../../../config/logger.js";
import { cache } from "../../../services/infrastructure/cache/cache.js";
import { getCsrfIdentifierFromRequest } from "../../../utils/csrfSimple.js";

const CAPTCHA_TTL_SECONDS = 3 * 60; // 3 minutes

export async function getCaptcha(req: Request, res: Response) {
  try {
    const ident = getCsrfIdentifierFromRequest(req);
    const code = ("0000" + crypto.randomInt(0, 10000)).slice(-4);

    // Store with both session and IP keys to handle session changes
    const sessionKey = ident ? `captcha:${ident.key}` : null;
    const ipKey = `captcha:default:${req.ip}`;

    // Always store with IP key
    await cache.set(ipKey, code, { ttl: CAPTCHA_TTL_SECONDS });
    
    // Also store with session key if available
    if (sessionKey) {
      await cache.set(sessionKey, code, { ttl: CAPTCHA_TTL_SECONDS });
    }

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    return res.status(200).json({ success: true, data: { code, ttl: CAPTCHA_TTL_SECONDS } });
  } catch (e: any) {
    logger.error("[CAPTCHA] generation failed:", e?.message || e);
    return res.status(500).json({ success: false, error: "Failed to generate captcha" });
  }
}

export default { getCaptcha };
