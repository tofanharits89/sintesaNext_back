/**
 * Unified Session Configuration
 * Consolidated from 3 types to single configuration for simplicity
 * Maintains enterprise security with clear, understandable timeouts
 */

import logger from "./logger.js";

export interface SessionConfig {
  // Active session timeout (sliding window) - when inactive users are logged out
  sessionTimeout: number;
  // Absolute maximum - user must login again after this duration regardless of activity
  absoluteTimeout: number;
  // Redis TTL - should be greater than absoluteTimeout
  redisTTL: number;
}

/**
 * Unified session configuration
 * Single config for all users - simplifies complexity while maintaining security
 */
export const sessionConfig: SessionConfig = {
  sessionTimeout: 2 * 60 * 60 * 1000, // 2 hours inactivity
  absoluteTimeout: 8 * 60 * 60 * 1000, // 8 hours max session
  redisTTL: 10 * 60 * 60 * 1000, // 10 hours Redis TTL (matches absolute timeout + 2h buffer)
};

/**
 * Get session config based on user role and remember me preference
 * Backwards compatible - merges the old 3-type logic into single config
 */
export function getSessionConfig(userRole: string, rememberMe = false): SessionConfig {
  // Start with base config
  let config = { ...sessionConfig };

  // Remember me extends the session timeout by 2 hours
  if (rememberMe) {
    const rememberMeSessionBonusMs = 2 * 60 * 60 * 1000;
    const rememberMeAbsoluteFloorMs = 10 * 60 * 60 * 1000; // 10 hours (reduced from 24h)

    config.sessionTimeout += rememberMeSessionBonusMs;
    config.absoluteTimeout = Math.max(config.absoluteTimeout, rememberMeAbsoluteFloorMs);

    // CRITICAL FIX: Ensure Redis TTL always matches absolute timeout with buffer
    // Prevents phantom sessions where cookies outlive server sessions
    const minimumRedisTtl = config.absoluteTimeout + (2 * 60 * 60 * 1000); // 2 hour buffer
    if (config.redisTTL < minimumRedisTtl) {
      config.redisTTL = minimumRedisTtl;
    }
  }

  // Admin users get standard timeouts (already secure enough)
  // No special handling needed - unified config is secure for all

  return config;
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

/**
 * Validate session TTL relationships at startup to prevent configuration issues
 */
export function validateSessionTTLs(): void {
  if (sessionConfig.sessionTimeout >= sessionConfig.absoluteTimeout) {
    logger.warn(
      `[Session Config] WARNING: sessionTimeout (${sessionConfig.sessionTimeout / 3600000}h) ` +
      `should be < absoluteTimeout (${sessionConfig.absoluteTimeout / 3600000}h) for proper session management`
    );
  }

  if (sessionConfig.redisTTL <= sessionConfig.absoluteTimeout) {
    logger.warn(
      `[Session Config] WARNING: redisTTL (${sessionConfig.redisTTL / 3600000}h) ` +
      `should be > absoluteTimeout (${sessionConfig.absoluteTimeout / 3600000}h) to prevent premature expiration`
    );
  }
}
