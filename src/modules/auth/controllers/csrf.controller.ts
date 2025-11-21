/**
 * CSRF Controller
 * Handles CSRF token operations
 */

import type { Request, Response } from "express";
import logger from "../../../config/logger.js";
import { AuthenticationError } from "../../../utils/standardErrors.js";
import { sendSuccess } from "../../../utils/responseHelpers.js";
import { generateCSRFResponse } from "../../../utils/csrfSimple.js";
import { COOKIE_NAMES } from "../../../config/cookies.js";

/**
 * Get CSRF token
 * Returns new CSRF token for forms
 */
export const getCSRFToken = async (req: Request, res: Response) => {
  try {
    // Require authenticated session; without it, CSRF token is meaningless
    const hasSid = typeof req.cookies?.[COOKIE_NAMES.SID] === "string";
    if (!hasSid) {
      throw new AuthenticationError("Authentication required for CSRF token");
    }

    const { token, expiresIn } = await generateCSRFResponse(req, res);

    return sendSuccess(res, { csrfToken: token, expiresIn });
  } catch (error: any) {
    logger.error("CSRF token generation failed:", error);
    throw new AuthenticationError("Failed to generate CSRF token");
  }
};
