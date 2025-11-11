/**
 * Unified Session Configuration - Simplified
 *
 * Simplifies the previous implementation by:
 * - Clear timeout hierarchy (inactivity < absolute < redis)
 * - Cookie TTL always matches absolute timeout (prevents phantom sessions)
 * - Single source of truth for all timeout calculations
 * - Startup validation to prevent configuration errors
 *
 * Timeout Hierarchy:
 * 1. sessionTimeout: inactivity window (sliding)
 * 2. absoluteTimeout: maximum session lifetime (hard limit)
 * 3. cookieMaxAge: browser cookie expiration (MUST match absoluteTimeout)
 * 4. redisTTL: server-side cache (absoluteTimeout + buffer)
 * 5. csrfTTL: CSRF token expiration (sessionTimeout + small buffer)
 */

import logger from "./logger.js";

export interface SessionConfig {
  // Active session timeout (sliding window) - when inactive users are logged out
  sessionTimeout: number;
  // Absolute maximum - user must login again after this duration regardless of activity
  absoluteTimeout: number;
  // Redis TTL - server-side cache expiration (> absoluteTimeout)
  redisTTL: number;
}

/**
 * Base session configuration
 * All timeouts in milliseconds
 */
const BASE_CONFIG: SessionConfig = {
  sessionTimeout: 2 * 60 * 60 * 1000, // 2 hours inactivity (sliding window)
  absoluteTimeout: 8 * 60 * 60 * 1000, // 8 hours max session lifetime
  redisTTL: 8.5 * 60 * 60 * 1000, // 8.5 hours Redis (absolute + 30 min buffer)
};

/**
 * Unified session configuration for all users
 * Simplifies complexity while maintaining security
 */
export const sessionConfig: SessionConfig = { ...BASE_CONFIG };

/**
 * Validate session configuration at startup
 * Ensures all timeouts are properly aligned to prevent security issues
 */
export function validateSessionConfig(): void {
  const errors: string[] = [];

  // sessionTimeout must be < absoluteTimeout (sliding window makes sense)
  if (sessionConfig.sessionTimeout >= sessionConfig.absoluteTimeout) {
    errors.push(
      `sessionTimeout (${sessionConfig.sessionTimeout / 3600000}h) must be < ` +
      `absoluteTimeout (${sessionConfig.absoluteTimeout / 3600000}h)`
    );
  }

  // redisTTL must be > absoluteTimeout (prevent premature expiration)
  if (sessionConfig.redisTTL <= sessionConfig.absoluteTimeout) {
    errors.push(
      `redisTTL (${sessionConfig.redisTTL / 3600000}h) must be > ` +
      `absoluteTimeout (${sessionConfig.absoluteTimeout / 3600000}h)`
    );
  }

  if (errors.length > 0) {
    const errorMsg = '[Session Config] Configuration errors:\n' + errors.join('\n');
    logger.error(errorMsg);
    throw new Error(errorMsg);
  }

  logger.info('[Session Config] Configuration validated successfully', {
    sessionTimeout: `${sessionConfig.sessionTimeout / 3600000} hours`,
    absoluteTimeout: `${sessionConfig.absoluteTimeout / 3600000} hours`,
    redisTTL: `${sessionConfig.redisTTL / 3600000} hours`,
  });
}

/**
 * Get session config based on user role and remember me preference
 *
 * Simplified approach:
 * - Remember me only extends the ABSOLUTE timeout (hard lifetime limit)
 * - Session timeout (inactivity) remains constant
 * - Redis TTL automatically adjusts with a consistent buffer
 *
 * This ensures:
 * - Active users stay logged in (sliding window)
 * - Sessions expire after max lifetime (absolute)
 * - Cookie expiration matches absolute timeout (prevents phantom sessions)
 */
export function getSessionConfig(userRole: string, rememberMe = false): SessionConfig {
  const config: SessionConfig = { ...BASE_CONFIG };

  // Remember me extends absolute timeout minimum
  if (rememberMe) {
    const REMEMBER_ME_ABSOLUTE_MIN = 10 * 60 * 60 * 1000; // 10 hours minimum
    config.absoluteTimeout = Math.max(BASE_CONFIG.absoluteTimeout, REMEMBER_ME_ABSOLUTE_MIN);

    // Redis TTL = absolute timeout + consistent 30 min buffer
    config.redisTTL = config.absoluteTimeout + (30 * 60 * 1000);
  }

  // Validate the config before returning
  if (config.sessionTimeout >= config.absoluteTimeout) {
    logger.error(
      `[Session Config] Invalid config: sessionTimeout >= absoluteTimeout ` +
      `(${config.sessionTimeout / 3600000}h >= ${config.absoluteTimeout / 3600000}h)`
    );
    throw new Error('Invalid session configuration');
  }

  if (config.redisTTL <= config.absoluteTimeout) {
    logger.error(
      `[Session Config] Invalid config: redisTTL <= absoluteTimeout ` +
      `(${config.redisTTL / 3600000}h <= ${config.absoluteTimeout / 3600000}h)`
    );
    throw new Error('Invalid session configuration');
  }

  return config;
}

/**
 * Get cookie max-age for session cookie
 * CRITICAL: Must match absolute timeout to prevent phantom sessions
 */
export function getSessionCookieMaxAge(config: SessionConfig): number {
  // Cookie max-age = absolute timeout (user must re-login after this)
  return Math.floor(config.absoluteTimeout / 1000);
}

/**
 * Get CSRF token TTL based on session config
 * Simplified: CSRF expires with session (absolute timeout + small buffer)
 */
export function getCsrfTokenTTL(config: SessionConfig): number {
  // CSRF should expire when session expires
  // Use absolute timeout + 5 min buffer for clock skew
  return Math.floor(config.absoluteTimeout / 1000) + 300;
}

/**
 * Session timeout utilities
 */
export class SessionTimeoutManager {
  /**
   * Check if token should be refreshed (refresh if >50% expired)
   */
  static shouldRefreshToken(tokenIssuedAt: Date, tokenExpiry: Date): boolean {
    const now = Date.now();
    const issuedTime = tokenIssuedAt.getTime();
    const expiryTime = tokenExpiry.getTime();

    const totalLifetime = expiryTime - issuedTime;
    const elapsed = now - issuedTime;
    const percentExpired = (elapsed / totalLifetime) * 100;

    return percentExpired >= 50; // Refresh if more than 50% expired
  }

  /**
   * Check if session has exceeded absolute timeout
   */
  static hasExceededAbsoluteTimeout(sessionCreatedAt: Date, config: SessionConfig): boolean {
    const now = Date.now();
    const created = sessionCreatedAt.getTime();
    const elapsed = now - created;

    return elapsed >= config.absoluteTimeout;
  }

  /**
   * Check if session is inactive
   */
  static isSessionInactive(lastActivityAt: Date, config: SessionConfig): boolean {
    const now = Date.now();
    const lastActivity = lastActivityAt.getTime();
    const elapsed = now - lastActivity;

    return elapsed >= config.sessionTimeout;
  }

  /**
   * Get session expiry warning time (5 minutes before expiry)
   */
  static getExpiryWarningTime(): number {
    return 5 * 60 * 1000; // 5 minutes in milliseconds
  }
}

/**
 * Default session configuration (for fallback)
 */
export const defaultSessionConfig: SessionConfig = sessionConfig;

/**
 * Get configuration summary for logging
 */
export function getSessionConfigSummary(config: SessionConfig): string {
  return `
Session Configuration:
- Session Timeout: ${config.sessionTimeout / 3600000} hours
- Absolute Timeout: ${config.absoluteTimeout / 3600000} hours
- Redis TTL: ${config.redisTTL / 3600000} hours
  `.trim();
}

export default sessionConfig;
