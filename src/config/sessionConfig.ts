/**
 * Unified Session Configuration - Simplified
 *
 * Timeout Hierarchy:
 * 1. sessionTimeout: inactivity window (sliding)
 * 2. absoluteTimeout: maximum session lifetime (hard limit)
 * 3. cookieMaxAge: browser cookie expiration (matches absoluteTimeout)
 * 4. redisTTL: server-side cache (absoluteTimeout + buffer)
 */

import logger from "./logger.js";

export interface SessionConfig {
  sessionTimeout: number;    // 2 hours inactivity
  absoluteTimeout: number;   // 8 hours max
  redisTTL: number;         // 8.5 hours Redis
}

const BASE_CONFIG: SessionConfig = {
  sessionTimeout: 2 * 60 * 60 * 1000,      // 2 hours
  absoluteTimeout: 8 * 60 * 60 * 1000,     // 8 hours
  redisTTL: 8.5 * 60 * 60 * 1000,          // 8.5 hours
};

export const sessionConfig: SessionConfig = { ...BASE_CONFIG };



/**
 * Validate session configuration at startup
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
 * - Cookie expiration matches absolute timeout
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
 * Cookie expires when session expires (absolute timeout)
 */
export function getSessionCookieMaxAge(config: SessionConfig): number {
  return Math.floor(config.absoluteTimeout / 1000);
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
