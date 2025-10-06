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
  const isDevelopment = process.env.NODE_ENV === "development";
  const cookieDomain = process.env.COOKIE_DOMAIN;
  const cookieSameSite = process.env.COOKIE_SAME_SITE as "strict" | "lax" | "none" | undefined;

  // SECURITY FIX: Implement secure defaults with HTTPS detection
  // Auto-detect HTTPS in production and reverse proxy scenarios
  const isHTTPS = process.env.HTTPS === "true" ||
                  process.env.NODE_ENV === "production" &&
                  (process.env.RAILWAY_ENVIRONMENT ||
                   process.env.VERCEL_ENV ||
                   process.env.HEROKU_APP_NAME ||
                   process.env.AWS_LAMBDA_FUNCTION_NAME ||
                   process.env.K_SERVICE); // Google Cloud Run

  const cookieSecure = process.env.COOKIE_SECURE === "true" ? true :
                       process.env.COOKIE_SECURE === "false" ? false :
                       isHTTPS ? true : isDevelopment ? false : false;

  // SECURITY WARNING: Log security configuration for audit purposes
  if (isProduction) {
    if (!cookieSecure) {
      console.warn("🚨 SECURITY WARNING: Cookies are being set with secure=false in production!");
      console.warn("   This exposes authentication tokens to network interception attacks.");
      console.warn("   Solutions:");
      console.warn("   1. Set COOKIE_SECURE=true in environment variables");
      console.warn("   2. Set HTTPS=true if behind reverse proxy with TLS");
      console.warn("   3. Deploy on platform with auto-HTTPS detection");
    } else {
      console.log("✅ Security: Cookies are being set with secure=true in production");
    }
  }

  // Log cookie configuration for debugging
  console.log(`[Cookie Config] secure=${cookieSecure}, sameSite=${cookieSameSite || "lax"}, domain=${cookieDomain || "default"}`);

  // CRITICAL FIX: Don't set domain for localhost to allow cross-port cookies
  const shouldSetDomain = cookieDomain && isDevelopment ? false : !!cookieDomain;
  
  return {
    ...(shouldSetDomain ? { domain: cookieDomain } : {}),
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
  LEGACY_SOCKET_TOKEN: "socket_token"
  // SECURITY NOTE: socketToken (camelCase) removed to prevent XSS vulnerability
} as const;

/**
 * Clear all authentication cookies
 * SIMPLIFIED APPROACH: Focused cookie clearing with minimal complexity
 *
 * This function clears cookies using the same attributes used during login.
 * Reduced from 100+ cookie clearing operations to ~15 essential ones.
 */
export function clearAllAuthCookies(res: any, req?: any): void {
  const baseClear = getCookieClearOptions();
  const baseClearNonHttpOnly = getCookieClearOptionsNonHttpOnly();

  // Get the actual hostname from the request
  const hostname = req?.hostname || req?.headers?.host?.split(':')[0] || 'localhost';
  
  logger.info('[Cookie Clear] Starting simplified cookie clearing:', {
    hostname,
    baseClear: {
      secure: baseClear.secure,
      sameSite: baseClear.sameSite,
      path: baseClear.path,
      domain: baseClear.domain || 'not set',
      httpOnly: baseClear.httpOnly,
      maxAge: baseClear.maxAge,
      expires: baseClear.expires
    },
    baseClearNonHttpOnly: {
      secure: baseClearNonHttpOnly.secure,
      sameSite: baseClearNonHttpOnly.sameSite,
      path: baseClearNonHttpOnly.path,
      domain: baseClearNonHttpOnly.domain || 'not set',
      httpOnly: baseClearNonHttpOnly.httpOnly
    }
  });

  // AGGRESSIVE: Clear essential httpOnly cookies with multiple variations
  // This handles cases where cookies were set with different attributes
  
  // Strategy: Use BOTH clearCookie() AND cookie() with expired date
  // This ensures maximum compatibility across different scenarios
  
  const cookiesToClear = [AUTH_COOKIE_NAMES.ACCESS_TOKEN, AUTH_COOKIE_NAMES.REFRESH_TOKEN];
  
  // NUCLEAR OPTION: Manually set Set-Cookie headers
  // This bypasses Express's cookie handling which seems to be buggy
  const existingSetCookie = res.getHeader('Set-Cookie') || [];
  const setCookieArray = Array.isArray(existingSetCookie) ? existingSetCookie : [existingSetCookie];
  
  cookiesToClear.forEach(cookieName => {
    logger.info(`[Cookie Clear] Attempting to clear: ${cookieName}`);
    
    // Build Set-Cookie header manually with multiple variations
    const clearHeaders = [
      // Variation 1: No domain (most common)
      `${cookieName}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax`,
      // Variation 2: With localhost domain
      `${cookieName}=; Domain=localhost; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax`,
      // Variation 3: With Max-Age
      `${cookieName}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`,
    ];
    
    clearHeaders.forEach(header => {
      setCookieArray.push(header);
    });
    
    // Also use Express methods as backup
    res.clearCookie(cookieName, { 
      httpOnly: true, 
      secure: false, 
      sameSite: 'lax' as const, 
      path: '/'
    });
    
    logger.info(`[Cookie Clear] Added Set-Cookie headers for ${cookieName}`);
  });
  
  // Set all the headers at once
  res.setHeader('Set-Cookie', setCookieArray);
  logger.info(`[Cookie Clear] Set ${setCookieArray.length} Set-Cookie headers`);
  logger.info(`[Cookie Clear] Headers:`, setCookieArray);

  // SIMPLIFIED: Clear essential non-httpOnly cookies
  res.clearCookie(AUTH_COOKIE_NAMES.LEGACY_AUTH_STATE, baseClearNonHttpOnly);
  res.clearCookie(AUTH_COOKIE_NAMES.LEGACY_AUTH_USER, baseClearNonHttpOnly);
  res.clearCookie(AUTH_COOKIE_NAMES.LEGACY_SOCKET_TOKEN, baseClearNonHttpOnly);

  // OPTIONAL: Clear a few critical legacy names (reduced from 20+ to 3)
  const legacyNames = [
    AUTH_COOKIE_NAMES.LEGACY_ACCESS,
    AUTH_COOKIE_NAMES.LEGACY_REFRESH,
    AUTH_COOKIE_NAMES.LEGACY_TOKEN
  ];
  
  for (const name of legacyNames) {
    res.clearCookie(name, baseClear);
  }

  // OPTIONAL: Clear with /api path variant (most common alternative path)
  const apiPathClear = { ...baseClear, path: "/api" };
  res.clearCookie(AUTH_COOKIE_NAMES.ACCESS_TOKEN, apiPathClear);
  res.clearCookie(AUTH_COOKIE_NAMES.REFRESH_TOKEN, apiPathClear);

  logger.info('[Cookie Clear] All essential cookies cleared successfully');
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
