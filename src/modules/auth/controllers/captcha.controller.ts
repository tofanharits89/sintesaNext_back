import type { Request, Response } from "express";
import crypto from "crypto";
import logger from "../../../config/logger.js";
import { cache } from "../../../services/cache.js";
import { ensureIdentifierForResponse } from "../../../utils/csrfUnified.js";

const CAPTCHA_TTL_SECONDS = 3 * 60; // 3 minutes

export async function getCaptcha(req: Request, res: Response) {
  try {
    const ident = ensureIdentifierForResponse(req, res);
    const code = ("0000" + crypto.randomInt(0, 10000)).slice(-4);
    const key = `captcha:${ident.key}`;

    await cache.set(key, code, { ttl: CAPTCHA_TTL_SECONDS });

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    return res.status(200).json({ success: true, data: { code, ttl: CAPTCHA_TTL_SECONDS } });
  } catch (e: any) {
    logger.error("[CAPTCHA] generation failed:", e?.message || e);
    return res.status(500).json({ success: false, error: "Failed to generate captcha" });
  }
}

export default { getCaptcha };
