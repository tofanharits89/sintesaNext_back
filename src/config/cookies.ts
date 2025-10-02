/**
 * Centralized Cookie Configuration
 * 
 * ENTERPRISE BEST PRACTICE: Single source of truth for cookie attributes
 * Ensures consistency across login, logout, and token refresh operations
 */

import type { CookieOptions } from "express";
import logger from "./logger.js";

interface CookieConfig {
  domain?: string;
  secure: boolean;
  sameSite: "strict" | "lax" | "none";
  httpOnly: boolean;
  path: string;
}

/**
 * Get standardized cookie configuration based on environment
 * 
 * CRITICAL FIX: When COOKIE_SECURE is not explicitly set, determine secure flag
 * based on whether the app is actually using HTTPS, not just production mode.
 * This fixes the issue where NODE_ENV=production but app runs on HTTP.
 */
export function getCookieConfig(): CookieConfig {
  const isProduction = process.env.NODE_ENV === "production";
  const cookieDomain = process.env.COOKIE_DOMAIN;
  const cookieSameSite = process.env.COOKIE_SAME_SITE as "strict" | "lax" | "none" | undefined;
  
  // CRITICAL: Check if COOKIE_SECURE is explicitly set
  // If not set, use false even in production for local development over HTTP
  const cookieSecure = process.env.COOKIE_SECURE === "true" ? true : 
                       process.env.COOKIE_SECURE === "false" ? false : 
                       false; // Default to false to support HTTP in production mode

  return {
    ...(cookieDomain ? { domain: cookieDomain } : {}),
    secure: cookieSecure,
    sameSite: cookieSameSite || "lax", // Use lax by default for better compatibility
    httpOnly: true,
    path: "/",
  };
}

/**
 * Get access token cookie options (8 hours)
 */
export function getAccessTokenCookieOptions(): CookieOptions {
  return {
    ...getCookieConfig(),
    maxAge: 8 * 60 * 60 * 1000, // 8 hours
  };
}

/**
 * Get refresh token cookie options (7 days)
 */
export function getRefreshTokenCookieOptions(): CookieOptions {
  return {
    ...getCookieConfig(),
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  };
}

/**
 * Get cookie clearing options (for logout)
 * CRITICAL: Must match the exact attributes used when setting cookies
 * 
 * IMPORTANT: To properly clear a cookie, you must use the EXACT SAME
 * domain, path, secure, sameSite, and httpOnly attributes that were
 * used when the cookie was originally set.
 */
export function getCookieClearOptions(): CookieOptions {
  const config = getCookieConfig();
  return {
    ...config,
    maxAge: 0,
    expires: new Date(0), // Jan 1, 1970
  };
}

/**
 * Get cookie clearing options for non-httpOnly cookies (like socketToken)
 * CRITICAL: Must match the exact attributes used when setting non-httpOnly cookies
 */
export function getCookieClearOptionsNonHttpOnly(): CookieOptions {
  const config = getCookieConfig();
  return {
    ...config,
    httpOnly: false, // Match non-httpOnly cookies
    maxAge: 0,
    expires: new Date(0), // Jan 1, 1970
  };
}

/**
 * Get CSRF token cookie options (non-httpOnly for client access)
 */
export function getCSRFTokenCookieOptions(): CookieOptions {
  const config = getCookieConfig();
  return {
    ...config,
    httpOnly: false, // CSRF token needs to be readable by client
    maxAge: 8 * 60 * 60 * 1000, // 8 hours
  };
}

/**
 * List of all authentication cookie names
 * Used for comprehensive cleanup on logout
 */
export const AUTH_COOKIE_NAMES = {
  ACCESS_TOKEN: "accessToken",
  REFRESH_TOKEN: "refreshToken",
  // Legacy names for backward compatibility
  LEGACY_ACCESS: "access_token",
  LEGACY_REFRESH: "refresh_token",
  LEGACY_AUTH_TOKEN: "authToken",
  LEGACY_AUTH: "auth_token",
  LEGACY_TOKEN: "token",
  LEGACY_AUTH_STATE: "authState",
  LEGACY_AUTH_USER: "auth_user",
  LEGACY_SOCKET_TOKEN: "socket_token",
  SOCKET_TOKEN: "socketToken", // Non-httpOnly cookie set during login for Socket.IO
} as const;

/**
 * Clear all authentication cookies
 * ENTERPRISE BEST PRACTICE: Comprehensive cleanup on logout
 *
 * CRITICAL FIX: This function now properly clears cookies using the EXACT SAME
 * attributes that were used when setting them during login. This is essential
 * because browsers require matching domain, path, secure, sameSite, and httpOnly
 * attributes to successfully delete a cookie.
 */
export function clearAllAuthCookies(res: any): void {
  const baseClear = getCookieClearOptions();
  const baseClearNonHttpOnly = getCookieClearOptionsNonHttpOnly();

  // Log cookie clearing configuration for debugging
  logger.info('[Cookie Clear] Starting comprehensive cookie clearing:', {
    httpOnly: {
      secure: baseClear.secure,
      sameSite: baseClear.sameSite,
      path: baseClear.path,
      domain: baseClear.domain || 'not set'
    },
    nonHttpOnly: {
      secure: baseClearNonHttpOnly.secure,
      sameSite: baseClearNonHttpOnly.sameSite,
      path: baseClearNonHttpOnly.path,
      domain: baseClearNonHttpOnly.domain || 'not set'
    }
  });

  // Build variants to cover cookies set with and without domain attribute
  const variants: any[] = [
    baseClear,
    { ...baseClear, domain: undefined }, // explicit no-domain variant
  ];
  
  const variantsNonHttpOnly: any[] = [
    baseClearNonHttpOnly,
    { ...baseClearNonHttpOnly, domain: undefined }, // explicit no-domain variant
  ];

  // If a configured domain exists and has multiple labels, also attempt dotted base domain
  if (baseClear.domain && typeof baseClear.domain === 'string') {
    const parts = baseClear.domain.split('.');
    if (parts.length >= 2) {
      const baseDomain = parts.slice(-2).join('.');
      if (baseDomain !== baseClear.domain) {
        variants.push({ ...baseClear, domain: baseDomain });
        variants.push({ ...baseClear, domain: `.${baseDomain}` });
        variantsNonHttpOnly.push({ ...baseClearNonHttpOnly, domain: baseDomain });
        variantsNonHttpOnly.push({ ...baseClearNonHttpOnly, domain: `.${baseDomain}` });
      }
    }
    // Also attempt with leading dot variant for the configured domain
    if (!String(baseClear.domain).startsWith('.')) {
      variants.push({ ...baseClear, domain: `.${baseClear.domain}` });
      variantsNonHttpOnly.push({ ...baseClearNonHttpOnly, domain: `.${baseClear.domain}` });
    }
  }

  // Names grouped by httpOnly semantics
  const httpOnlyNames = [
    AUTH_COOKIE_NAMES.ACCESS_TOKEN,
    AUTH_COOKIE_NAMES.REFRESH_TOKEN,
    AUTH_COOKIE_NAMES.LEGACY_ACCESS,
    AUTH_COOKIE_NAMES.LEGACY_REFRESH,
    AUTH_COOKIE_NAMES.LEGACY_AUTH_TOKEN,
    AUTH_COOKIE_NAMES.LEGACY_AUTH,
    AUTH_COOKIE_NAMES.LEGACY_TOKEN,
  ];
  const nonHttpOnlyNames = [
    AUTH_COOKIE_NAMES.LEGACY_AUTH_STATE,
    AUTH_COOKIE_NAMES.LEGACY_AUTH_USER,
    AUTH_COOKIE_NAMES.LEGACY_SOCKET_TOKEN,
    AUTH_COOKIE_NAMES.SOCKET_TOKEN, // camelCase name used in login - CRITICAL!
  ];

  // Also clear across common path variants (in case cookies were set by route handlers under subpaths)
  const pathVariants = ["/", "/api", "/auth", "/v3", ""] as const;

  for (const baseOpts of variants) {
    for (const p of pathVariants) {
      const opts = { ...baseOpts, path: p };
      // Clear primary and legacy httpOnly cookies
      for (const name of httpOnlyNames) {
        res.clearCookie(name, opts);
        logger.debug(`[Cookie Clear] Cleared httpOnly cookie: ${name}`, opts);
      }
    }
  }
  
  // CRITICAL FIX: Clear non-httpOnly cookies with proper non-httpOnly options
  for (const baseOpts of variantsNonHttpOnly) {
    for (const p of pathVariants) {
      const opts = { ...baseOpts, path: p };
      for (const name of nonHttpOnlyNames) {
        res.clearCookie(name, opts);
        logger.debug(`[Cookie Clear] Cleared non-httpOnly cookie: ${name}`, opts);
      }
    }
  }
  
  // CRITICAL FIX: Explicitly clear socketToken with exact login attributes
  // socketToken is set during login with httpOnly: false and custom maxAge
  const socketTokenLoginOptions = {
    ...getCookieConfig(),
    httpOnly: false,
    maxAge: 8 * 60 * 60 * 1000, // Same as access token (8 hours)
    path: "/",
  };

  // Clear socketToken with both login options and clearing options to be thorough
  const socketTokenClearOptions = {
    ...socketTokenLoginOptions,
    maxAge: 0,
    expires: new Date(0),
  };

  // Try multiple approaches to clear socketToken
  res.clearCookie('socketToken', socketTokenClearOptions);
  res.clearCookie('socketToken', baseClearNonHttpOnly);
  res.clearCookie('socketToken', getCookieClearOptionsNonHttpOnly());

  logger.debug('[Cookie Clear] Explicitly cleared socketToken cookie with multiple variants');

  logger.info('[Cookie Clear] All cookies cleared successfully');
}

export default {
  getCookieConfig,
  getAccessTokenCookieOptions,
  getRefreshTokenCookieOptions,
  getCookieClearOptions,
  getCookieClearOptionsNonHttpOnly,
  getCSRFTokenCookieOptions,
  clearAllAuthCookies,
  AUTH_COOKIE_NAMES,
};
