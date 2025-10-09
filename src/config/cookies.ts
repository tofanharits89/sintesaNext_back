/**
 * Simplified Cookie Configuration
 * Secure HTTP-only cookies with minimal complexity
 * Single source of truth for cookie settings
 */

import type { CookieOptions } from "express";
import logger from "./logger.js";

// Single cookie names - no legacy variations
export const COOKIE_NAMES = {
  ACCESS: "access_token",
  REFRESH: "refresh_token",
  CSRF: "csrf_token", // Non-HTTP-only for client access
} as const;

// Base cookie configuration
export function getCookieConfig(): CookieOptions {
  const isProduction = process.env.NODE_ENV === "production";
  const isHTTPS = process.env.HTTPS === "true" || isProduction;
  
  // Use environment variables for cookie configuration
  const cookieSecure = process.env.COOKIE_SECURE === "true" || isHTTPS;
  const cookieSameSite = process.env.COOKIE_SAME_SITE === "none" ? "none" : 
                        process.env.COOKIE_SAME_SITE === "lax" ? "lax" : 
                        isProduction ? "strict" : "none"; // none in dev for cross-port

  return {
    httpOnly: true,        // Prevents JavaScript access (security)
    secure: cookieSecure,   // Use environment variable
    sameSite: cookieSameSite, // Use environment variable
    path: "/",             // Available site-wide
    domain: undefined,    // No domain restriction for localhost dev
  };
}

// Access token cookie (30 minutes)
export function getAccessTokenOptions(): CookieOptions {
  return {
    ...getCookieConfig(),
    maxAge: 30 * 60 * 1000, // 30 minutes
  };
}

// Refresh token cookie (7 days)
export function getRefreshTokenOptions(): CookieOptions {
  return {
    ...getCookieConfig(),
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  };
}

// CSRF token cookie (non-HTTP-only for client access)
export function getCSRFTokenOptions(): CookieOptions {
  return {
    ...getCookieConfig(),
    httpOnly: false,        // Client needs to read CSRF token
    maxAge: 30 * 60 * 1000, // 30 minutes
  };
}

// Cookie clearing options
export function getClearOptions(): CookieOptions {
  return {
    ...getCookieConfig(),
    maxAge: 0,
    expires: new Date(0), // Jan 1, 1970
  };
}

/**
 * CSRF token cookie options (alias for backward compatibility)
 */
export function getCSRFTokenCookieOptions(): CookieOptions {
  return getCSRFTokenOptions();
}

/**
 * Simple cookie management utility
 * Set, clear, and manage HTTP-only cookies
 */
export class CookieManager {
  /**
   * Set authentication cookies
   */
  static setAuthCookies(res: any, accessToken: string, refreshToken: string): void {
    try {
      res.cookie(COOKIE_NAMES.ACCESS, accessToken, getAccessTokenOptions());
      res.cookie(COOKIE_NAMES.REFRESH, refreshToken, getRefreshTokenOptions());
      
      logger.info("Auth cookies set successfully");
    } catch (error) {
      logger.error("Failed to set auth cookies:", error);
    }
  }

  /**
   * Set CSRF token cookie
   */
  static setCSRFToken(res: any, csrfToken: string): void {
    try {
      res.cookie(COOKIE_NAMES.CSRF, csrfToken, getCSRFTokenOptions());
      logger.debug("CSRF cookie set");
    } catch (error) {
      logger.error("Failed to set CSRF cookie:", error);
    }
  }

  /**
   * Clear all authentication cookies
   */
  static clearAuthCookies(res: any): void {
    try {
      const clearOptions = getClearOptions();
      
      res.clearCookie(COOKIE_NAMES.ACCESS, clearOptions);
      res.clearCookie(COOKIE_NAMES.REFRESH, clearOptions);
      res.clearCookie(COOKIE_NAMES.CSRF, { ...clearOptions, httpOnly: false });
      
      // Also try with domain variations
      const hostname = process.env.COOKIE_DOMAIN || "localhost";
      res.clearCookie(COOKIE_NAMES.ACCESS, { ...clearOptions, domain: hostname });
      res.clearCookie(COOKIE_NAMES.REFRESH, { ...clearOptions, domain: hostname });
      res.clearCookie(COOKIE_NAMES.ACCESS, { ...clearOptions, domain: `.${hostname}` });
      res.clearCookie(COOKIE_NAMES.REFRESH, { ...clearOptions, domain: `.${hostname}` });
      
      logger.info("Auth cookies cleared successfully");
    } catch (error) {
      logger.error("Failed to clear auth cookies:", error);
    }
  }

  /**
   * Get cookie names for testing/validation
   */
  static getCookieNames() {
    return { ...COOKIE_NAMES };
  }
}

// Validate cookie configuration on startup
export function validateCookieConfig(): void {
  const config = getCookieConfig();
  
  if (process.env.NODE_ENV === "production" && !config.secure) {
    logger.warn("🚨 WARNING: Cookies are not secure in production!");
  }
  
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length < 32) {
    logger.warn("🚨 WARNING: JWT_SECRET should be at least 32 characters!");
  }
  
  logger.info("Cookie configuration validated:", {
    httpOnly: config.httpOnly,
    secure: config.secure,
    sameSite: config.sameSite,
    path: config.path,
    domain: config.domain || "default",
  });
}

export default CookieManager;