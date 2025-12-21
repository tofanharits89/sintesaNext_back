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

    // Determine client IP consistently (same approach as login)
    const xff = (req.headers as any)["x-forwarded-for"] as string | string[] | undefined;
    const clientIp = Array.isArray(xff)
      ? xff[0]
      : typeof xff === "string"
        ? xff.split(",")[0].trim()
        : (req as any).ip;

    // Store with both session and IP keys to handle session changes
    const sessionKey = ident ? `captcha:${ident.key}` : null;
    const ipKey = `captcha:default:${clientIp}`;

    // Always store with IP key
    const ipStored = await cache.set(ipKey, code, { ttl: CAPTCHA_TTL_SECONDS });
    
    // Also store with session key if available
    let sessionStored = true;
    if (sessionKey) {
      sessionStored = await cache.set(sessionKey, code, { ttl: CAPTCHA_TTL_SECONDS });
    }

    // If cache write failed, don't return a captcha that can't be validated
    if (!ipStored || !sessionStored) {
      logger.warn("[CAPTCHA] Cache write failed - refusing to issue captcha", {
        ipStored,
        sessionStored,
        hasSessionKey: !!sessionKey,
      });
      return res.status(503).json({ success: false, error: "Captcha service unavailable" });
    }

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    return res.status(200).json({ success: true, data: { code, ttl: CAPTCHA_TTL_SECONDS } });
  } catch (e: any) {
    logger.error("[CAPTCHA] generation failed:", e?.message || e);
    return res.status(500).json({ success: false, error: "Failed to generate captcha" });
  }
}

export default { getCaptcha };
