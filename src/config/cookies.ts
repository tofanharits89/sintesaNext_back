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
  CSRF: "XSRF-TOKEN", // Non-HTTP-only for client access
  CSRF_SESSION: "csrf_sid",
} as const;

// Base cookie configuration
export function getCookieConfig(): CookieOptions {
  const isProduction = process.env.NODE_ENV === "production";
  const isHTTPS = process.env.HTTPS === "true";
  
  // Use environment variables for cookie configuration - respect COOKIE_SECURE setting
  // No-behavior-change default: honor explicit setting; optional secure-by-default via flag
  const forceSecureDefault = process.env.COOKIE_FORCE_SECURE_DEFAULT === "true";
  const cookieSecure =
    process.env.COOKIE_SECURE === "true"
      ? true
      : process.env.COOKIE_SECURE === "false"
        ? false
        : forceSecureDefault && isProduction
          ? true
          : false;
  const cookieSameSite = process.env.COOKIE_SAME_SITE === "none" ? "none" : 
                        process.env.COOKIE_SAME_SITE === "lax" ? "lax" : 
                        process.env.COOKIE_SAME_SITE === "strict" ? "strict" :
                        isProduction ? "strict" : "lax"; // FIXED: Use lax in dev instead of none

  return {
    httpOnly: true,        // Prevents JavaScript access (security)
    secure: cookieSecure,   // Use environment variable
    sameSite: cookieSameSite, // Use environment variable
    path: "/",             // Available site-wide
    domain: undefined,    // No domain restriction for localhost dev
  };
}

// Access token cookie (31 minutes - aligned with JWT TTL)
// SECURITY FIX: Changed from 30m to 31m to align with session cache TTL
export function getAccessTokenOptions(): CookieOptions {
  return {
    ...getCookieConfig(),
    maxAge: 31 * 60 * 1000, // 31 minutes (aligned with JWT and cache)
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
    maxAge: 8 * 60 * 60 * 1000, // 8 hours
  };
}

export function getCSRFSessionOptions(): CookieOptions {
  return {
    ...getCookieConfig(),
    httpOnly: true,
    maxAge: 8 * 60 * 60 * 1000, // 8 hours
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
   * Clear a single cookie with comprehensive domain handling
   * SECURITY FIX: Ensures cookies are cleared across all possible domain configurations
   *
   * @param res - Express response object
   * @param cookieName - Name of cookie to clear
   * @param options - Base cookie options (httpOnly, etc.)
   */
  static clearCookieWithDomains(res: any, cookieName: string, options: CookieOptions): void {
    const clearOptions = {
      ...options,
      maxAge: 0,
      expires: new Date(0),
    };

    // Strategy 1: Primary clear - no domain
    res.clearCookie(cookieName, clearOptions);

    // Strategy 2: If COOKIE_DOMAIN is set, try multiple clearing approaches
    const cookieDomain = process.env.COOKIE_DOMAIN;
    if (cookieDomain) {
      // 2a: Clear with explicit domain as-is
      res.clearCookie(cookieName, { ...clearOptions, domain: cookieDomain });

      // 2b: Clear with leading dot for subdomain support
      if (!cookieDomain.startsWith('.')) {
        res.clearCookie(cookieName, { ...clearOptions, domain: `.${cookieDomain}` });
      }
    }

    // Strategy 3: Detect and handle localhost specially
    // Only in development, not in test or production
    const isDevelopment = process.env.NODE_ENV === 'development';
    const hostname = process.env.HOSTNAME;

    if (isDevelopment || hostname === 'localhost') {
      res.clearCookie(cookieName, { ...clearOptions, domain: 'localhost' });
      res.clearCookie(cookieName, { ...clearOptions, domain: '127.0.0.1' });
    }

    // Strategy 4: For production with custom domains, try additional patterns
    if (cookieDomain && process.env.NODE_ENV === 'production') {
      // 4a: Try clearing root domain if current is subdomain
      if (cookieDomain.includes('.') && !cookieDomain.startsWith('.')) {
        const rootDomain = cookieDomain.split('.').slice(-2).join('.');
        res.clearCookie(cookieName, { ...clearOptions, domain: rootDomain });
        res.clearCookie(cookieName, { ...clearOptions, domain: `.${rootDomain}` });
      }

      // 4b: Try with www subdomain prefix if not present
      if (!cookieDomain.startsWith('www.') && !cookieDomain.startsWith('.www.')) {
        const wwwDomain = `www.${cookieDomain.replace(/^\.+/, '')}`;
        res.clearCookie(cookieName, { ...clearOptions, domain: wwwDomain });
        res.clearCookie(cookieName, { ...clearOptions, domain: `.${wwwDomain}` });
      }
    }
  }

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
   * Set anonymous CSRF session identifier
   */
  static setCSRFSession(res: any, sessionId: string): void {
    try {
      res.cookie(COOKIE_NAMES.CSRF_SESSION, sessionId, getCSRFSessionOptions());
      logger.debug("CSRF session cookie set");
    } catch (error) {
      logger.error("Failed to set CSRF session cookie:", error);
    }
  }

  /**
   * Clear anonymous CSRF session identifier
   */
  static clearCSRFSession(res: any): void {
    try {
      const clearOptions = { ...getClearOptions(), httpOnly: true };
      this.clearCookieWithDomains(res, COOKIE_NAMES.CSRF_SESSION, clearOptions);
    } catch (error) {
      logger.error("Failed to clear CSRF session cookie:", error);
    }
  }

  /**
   * Clear all authentication cookies with comprehensive domain handling
   * SECURITY FIX: Ensures cookies are cleared across all possible domain configurations
   *
   * This handles multiple scenarios:
   * - Cookies set without domain (current host only)
   * - Cookies set with explicit domain
   * - Cookies set with wildcard domain (.example.com)
   * - Cookies set on localhost
   * - Cookies set on subdomains
   */
  static clearAuthCookies(res: any): void {
    try {
      const clearOptions = getClearOptions();
      const csrfClearOptions = { ...clearOptions, httpOnly: false };

      // Clear each cookie type with comprehensive domain handling
      this.clearCookieWithDomains(res, COOKIE_NAMES.ACCESS, clearOptions);
      this.clearCookieWithDomains(res, COOKIE_NAMES.REFRESH, clearOptions);
      this.clearCookieWithDomains(res, COOKIE_NAMES.CSRF, csrfClearOptions);

      // Also clear CSRF session cookie with comprehensive domain handling
      this.clearCookieWithDomains(res, COOKIE_NAMES.CSRF_SESSION, clearOptions);

      logger.info("Auth cookies cleared successfully with comprehensive domain handling");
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
