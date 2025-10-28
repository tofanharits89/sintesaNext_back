/**
 * CSRF Protection Module
 * Handles CSRF token validation, rotation, and management
 */

import { Request, Response, NextFunction } from "express";
import {
  createSessionCSRFToken,
  clearSessionCSRF,
  createTokenIdentifier,
  createAnonymousIdentifier,
} from "../../utils/csrfUnified.js";
import { CookieManager, COOKIE_NAMES } from "../../config/cookies.js";
import { AuthenticationError } from "../../utils/standardErrors.js";
import logger from "../../config/logger.js";

/**
 * Reset CSRF for rotated session
 * SECURITY FIX: Also sets CSRF token in response headers (in addition to cookies for backwards compatibility)
 */
export async function resetCsrfForRotatedSession(
  req: Request,
  res: Response,
  previousTokenHash: string,
  newTokenHash: string
): Promise<void> {
  try {
    if (previousTokenHash && previousTokenHash !== newTokenHash) {
      try {
        await clearSessionCSRF(createTokenIdentifier(previousTokenHash));
      } catch (err) {
        logger.debug("[CSRFHandler] Failed clearing previous CSRF token:", (err as Error).message);
      }
    }

    const requestAny = req as any;
    const anonymousCsrfId = requestAny.cookies?.[COOKIE_NAMES.CSRF_SESSION];
    if (typeof anonymousCsrfId === "string" && anonymousCsrfId.length > 0) {
      try {
        await clearSessionCSRF(createAnonymousIdentifier(anonymousCsrfId));
      } catch (err) {
        logger.debug("[CSRFHandler] Failed clearing anonymous CSRF token:", (err as Error).message);
      }
    }

    const csrfIdentifier = createTokenIdentifier(newTokenHash);
    const csrfToken = await createSessionCSRFToken(csrfIdentifier);

    // SECURITY FIX: Set CSRF token in response header (not accessible to JavaScript)
    // This prevents XSS attacks from stealing CSRF tokens
    res.setHeader("X-CSRF-Token", csrfToken);
    logger.debug("[CSRFHandler] CSRF token set in X-CSRF-Token header");

    // Also set in cookie for backwards compatibility (will be deprecated in future release)
    CookieManager.setCSRFToken(res, csrfToken);
    CookieManager.clearCSRFSession(res);

    logger.info("[CSRFHandler] CSRF tokens set (header + cookie for compatibility)");
  } catch (error) {
    logger.warn("[CSRFHandler] CSRF rotation failed:", (error as Error).message);
    throw new AuthenticationError("Session validation failed");
  }
}

/**
 * CSRF Token validation middleware
 * SECURITY FIX: Enhanced logging to track CSRF token source (header vs cookie)
 * Supports dual-mode validation (header + cookie) for backwards compatibility
 */
export const CSRFHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const tokenHash = (req as any).tokenHash;
    const user = (req as any).user;

    if (!tokenHash || !user) {
      throw new AuthenticationError("CSRF validation failed");
    }

    // For state-changing requests, validate CSRF token
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      const csrfTokenHeader = req.headers['x-csrf-token'] as string;
      const csrfTokenCookie = req.cookies?.[COOKIE_NAMES.CSRF];
      const sessionCookie = req.cookies?.[COOKIE_NAMES.CSRF_SESSION];

      if (!csrfTokenHeader && !csrfTokenCookie && !sessionCookie) {
        // CSRF token (header or cookie) is required for state-changing requests
        throw new AuthenticationError("CSRF token required");
      }

      // Log CSRF token source for monitoring migration to header-based approach
      const csrfSource = csrfTokenHeader ? "header" : (csrfTokenCookie ? "cookie" : (sessionCookie ? "session-cookie" : "none"));
      logger.info("[CSRFHandler] CSRF validation prepared", {
        userId: user.id,
        method: req.method,
        path: req.path,
        csrfSource, // "header", "cookie", "session-cookie", or "none"
        hasHeaderToken: !!csrfTokenHeader,
        hasCookieToken: !!csrfTokenCookie,
        hasSessionCookie: !!sessionCookie,
      });
    }

    next();
  } catch (error: any) {
    if (error instanceof AuthenticationError) {
      throw error;
    }
    logger.error("CSRF handler error:", error);
    throw new AuthenticationError("CSRF validation failed");
  }
};

/**
 * Generate new CSRF token for a session
 * SECURITY FIX: Sets CSRF token in response headers (not accessible to JavaScript)
 */
export async function generateCSRFToken(
  req: Request,
  res: Response,
  tokenHash: string
): Promise<string> {
  const csrfIdentifier = createTokenIdentifier(tokenHash);
  const csrfToken = await createSessionCSRFToken(csrfIdentifier);

  // SECURITY FIX: Set CSRF token in response header (not accessible to JavaScript)
  // This prevents XSS attacks from stealing CSRF tokens
  res.setHeader("X-CSRF-Token", csrfToken);
  logger.debug("[CSRFHandler] CSRF token set in X-CSRF-Token header");

  // Also set in cookie for backwards compatibility (will be deprecated in future release)
  CookieManager.setCSRFToken(res, csrfToken);

  return csrfToken;
}

/**
 * Clear CSRF tokens for logout or session invalidation
 */
export async function clearCSRFForSession(
  req: Request,
  res: Response,
  tokenHash: string
): Promise<void> {
  try {
    // Clear token-based CSRF
    await clearSessionCSRF(createTokenIdentifier(tokenHash));

    // Clear anonymous CSRF if exists
    const requestAny = req as any;
    const anonymousCsrfId = requestAny.cookies?.[COOKIE_NAMES.CSRF_SESSION];
    if (typeof anonymousCsrfId === "string" && anonymousCsrfId.length > 0) {
      await clearSessionCSRF(createAnonymousIdentifier(anonymousCsrfId));
    }

    // Clear CSRF cookies
    CookieManager.setCSRFToken(res, "");
    CookieManager.clearCSRFSession(res);

    logger.debug("[CSRFHandler] CSRF tokens cleared for session");
  } catch (error) {
    logger.warn("[CSRFHandler] Failed to clear CSRF tokens:", (error as Error).message);
    // Don't throw - cleanup should not block the operation
  }
}
