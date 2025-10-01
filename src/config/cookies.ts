/**
 * Centralized Cookie Configuration
 * 
 * ENTERPRISE BEST PRACTICE: Single source of truth for cookie attributes
 * Ensures consistency across login, logout, and token refresh operations
 */

import type { CookieOptions } from "express";

interface CookieConfig {
  domain?: string;
  secure: boolean;
  sameSite: "strict" | "lax" | "none";
  httpOnly: boolean;
  path: string;
}

/**
 * Get standardized cookie configuration based on environment
 */
export function getCookieConfig(): CookieConfig {
  const isProduction = process.env.NODE_ENV === "production";
  const cookieDomain = process.env.COOKIE_DOMAIN;
  const cookieSameSite = process.env.COOKIE_SAME_SITE as "strict" | "lax" | "none" | undefined;
  const cookieSecure = process.env.COOKIE_SECURE === "true";

  return {
    ...(cookieDomain ? { domain: cookieDomain } : {}),
    secure: cookieSecure !== undefined ? cookieSecure : isProduction,
    sameSite: cookieSameSite || (isProduction ? "strict" : "lax"),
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
 */
export function getCookieClearOptions(): CookieOptions {
  return {
    ...getCookieConfig(),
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
} as const;

/**
 * Clear all authentication cookies
 * ENTERPRISE BEST PRACTICE: Comprehensive cleanup on logout
 */
export function clearAllAuthCookies(res: any): void {
  const clearOptions = getCookieClearOptions();
  
  // Clear primary cookies
  res.clearCookie(AUTH_COOKIE_NAMES.ACCESS_TOKEN, clearOptions);
  res.clearCookie(AUTH_COOKIE_NAMES.REFRESH_TOKEN, clearOptions);
  
  // Clear legacy cookies for backward compatibility
  res.clearCookie(AUTH_COOKIE_NAMES.LEGACY_ACCESS, clearOptions);
  res.clearCookie(AUTH_COOKIE_NAMES.LEGACY_REFRESH, clearOptions);
  res.clearCookie(AUTH_COOKIE_NAMES.LEGACY_AUTH_TOKEN, clearOptions);
  res.clearCookie(AUTH_COOKIE_NAMES.LEGACY_AUTH, clearOptions);
  res.clearCookie(AUTH_COOKIE_NAMES.LEGACY_TOKEN, clearOptions);
  
  // Clear non-httpOnly legacy cookies
  const nonHttpOnlyClearOptions = { ...clearOptions, httpOnly: false };
  res.clearCookie(AUTH_COOKIE_NAMES.LEGACY_AUTH_STATE, nonHttpOnlyClearOptions);
  res.clearCookie(AUTH_COOKIE_NAMES.LEGACY_AUTH_USER, nonHttpOnlyClearOptions);
  res.clearCookie(AUTH_COOKIE_NAMES.LEGACY_SOCKET_TOKEN, nonHttpOnlyClearOptions);
}

export default {
  getCookieConfig,
  getAccessTokenCookieOptions,
  getRefreshTokenCookieOptions,
  getCookieClearOptions,
  getCSRFTokenCookieOptions,
  clearAllAuthCookies,
  AUTH_COOKIE_NAMES,
};
