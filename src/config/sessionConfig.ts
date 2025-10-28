/**
 * Simplified Session Configuration
 * Reduced complexity while maintaining enterprise security
 * Moved from 6 role-based configs to 3 simple session types
 */

import logger from "./logger.js";

export type SessionType = "admin" | "standard" | "extended";

export interface SessionConfig {
  accessTokenTTL: number; // seconds
  refreshTokenTTL: number; // seconds
  absoluteSessionTimeout: number; // seconds
  inactivityTimeout: number; // seconds
}

/**
 * Simplified session types - reduced from 6 to 3 for better maintainability
 *
 * SECURITY FIX: Cache TTL now matches JWT TTL (31 minutes) to prevent premature logout
 * - accessTokenTTL aligned with JWT ACCESS_EXPIRY (31 minutes)
 * - refreshTokenTTL aligned with JWT refresh token expiry (7 days)
 * - inactivityTimeout controls when inactive users are logged out
 * - Active users stay logged in via activity-based cache extension
 */
export const sessionConfigs: Record<SessionType, SessionConfig> = {
  // Admin sessions: Shorter timeouts for high-security accounts
  admin: {
    accessTokenTTL: 31 * 60, // 31 minutes (aligns with JWT ACCESS_EXPIRY)
    refreshTokenTTL: 7 * 24 * 60 * 60, // 7 days (matches JWT)
    absoluteSessionTimeout: 8 * 60 * 60, // 8 hours max session
    inactivityTimeout: 2 * 60 * 60, // 2 hours inactivity = logout
  },

  // Standard sessions: Balanced for regular users
  standard: {
    accessTokenTTL: 31 * 60, // 31 minutes (matches JWT)
    refreshTokenTTL: 7 * 24 * 60 * 60, // 7 days (matches JWT)
    absoluteSessionTimeout: 16 * 60 * 60, // 16 hours max session
    inactivityTimeout: 2 * 60 * 60, // 2 hours inactivity = logout
  },

  // Extended sessions: For "remember me" functionality
  extended: {
    accessTokenTTL: 31 * 60, // 31 minutes (matches JWT)
    refreshTokenTTL: 7 * 24 * 60 * 60, // 7 days (matches JWT)
    absoluteSessionTimeout: 24 * 60 * 60, // 24 hours max session
    inactivityTimeout: 4 * 60 * 60, // 4 hours inactivity = logout
  },
};

/**
 * Get session config based on user role and remember me preference
 */
export function getSessionConfig(userRole: string, rememberMe = false): SessionConfig {
  // Admin users (super_admin, co_admin) get admin sessions
  if (userRole === 'super_admin' || userRole === 'co_admin') {
    return sessionConfigs.admin;
  }
  
  // Remember me users get extended sessions
  if (rememberMe) {
    return sessionConfigs.extended;
  }
  
  // Default to standard sessions
  return sessionConfigs.standard;
}

/**
 * Simplified session timeout utilities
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
    
    return elapsed >= (config.absoluteSessionTimeout * 1000);
  }
  
  /**
   * Check if session is inactive
   */
  static isSessionInactive(lastActivityAt: Date, config: SessionConfig): boolean {
    const now = Date.now();
    const lastActivity = lastActivityAt.getTime();
    const elapsed = now - lastActivity;
    
    return elapsed >= (config.inactivityTimeout * 1000);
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
export const defaultSessionConfig: SessionConfig = sessionConfigs.standard;

/**
 * Get configuration summary for logging
 */
export function getSessionConfigSummary(config: SessionConfig): string {
  return `
Session Configuration:
- Access Token: ${config.accessTokenTTL / 60} minutes
- Refresh Token: ${config.refreshTokenTTL / 3600} hours
- Absolute Timeout: ${config.absoluteSessionTimeout / 3600} hours
- Inactivity Timeout: ${config.inactivityTimeout / 3600} hours
  `.trim();
}

export default sessionConfigs;

/**
 * Validate session TTL relationships at startup to prevent configuration issues
 */
export function validateSessionTTLs(): void {
  Object.entries(sessionConfigs).forEach(([type, config]) => {
    if (config.inactivityTimeout <= config.accessTokenTTL) {
      logger.warn(
        `[Session Config] WARNING: ${type} inactivityTimeout (${config.inactivityTimeout}s) ` +
        `should be > accessTokenTTL (${config.accessTokenTTL}s) for proper sliding window`
      );
    }
  });
}