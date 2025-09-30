/**
 * Session Configuration for Enterprise-Grade Security
 * 
 * Implements:
 * - Shorter token lifetimes (30min access, 7 days refresh)
 * - Absolute session timeout (24 hours max)
 * - Sliding refresh window (only refresh if >50% expired)
 * - Session activity tracking
 */

import logger from "./logger.js";

export interface SessionConfig {
  // Token expiry times (in seconds)
  accessTokenTTL: number;
  refreshTokenTTL: number;
  
  // Absolute session timeout (in seconds)
  absoluteSessionTimeout: number;
  
  // Sliding window configuration
  refreshThresholdPercent: number; // Only refresh if token is >X% expired
  
  // Activity timeout (in seconds)
  inactivityTimeout: number;
  
  // Cookie settings
  cookieMaxAge: {
    access: number;
    refresh: number;
  };
}

/**
 * Enterprise-grade session configuration
 */
export const sessionConfig: SessionConfig = {
  // Access token: 30 minutes (enterprise standard)
  accessTokenTTL: Number(process.env.JWT_ACCESS_EXPIRY_SECONDS) || 30 * 60, // 1800 seconds
  
  // Refresh token: 7 days (with sliding window)
  refreshTokenTTL: Number(process.env.JWT_REFRESH_EXPIRY_SECONDS) || 7 * 24 * 60 * 60, // 604800 seconds
  
  // Absolute session timeout: 24 hours (forced logout regardless of activity)
  absoluteSessionTimeout: Number(process.env.SESSION_ABSOLUTE_TIMEOUT_SECONDS) || 24 * 60 * 60, // 86400 seconds
  
  // Sliding window: only refresh if token is >50% expired
  refreshThresholdPercent: Number(process.env.SESSION_REFRESH_THRESHOLD_PERCENT) || 50,
  
  // Inactivity timeout: 2 hours (logout if no activity)
  inactivityTimeout: Number(process.env.SESSION_INACTIVITY_TIMEOUT_SECONDS) || 2 * 60 * 60, // 7200 seconds
  
  // Cookie max age (in milliseconds)
  cookieMaxAge: {
    access: (Number(process.env.JWT_ACCESS_EXPIRY_SECONDS) || 30 * 60) * 1000,
    refresh: (Number(process.env.JWT_REFRESH_EXPIRY_SECONDS) || 7 * 24 * 60 * 60) * 1000,
  },
};

/**
 * Get human-readable session config summary
 */
export function getSessionConfigSummary(): string {
  const { accessTokenTTL, refreshTokenTTL, absoluteSessionTimeout, inactivityTimeout } = sessionConfig;
  
  return `
Session Configuration:
- Access Token: ${accessTokenTTL / 60} minutes
- Refresh Token: ${refreshTokenTTL / 3600} hours
- Absolute Timeout: ${absoluteSessionTimeout / 3600} hours
- Inactivity Timeout: ${inactivityTimeout / 3600} hours
- Refresh Threshold: ${sessionConfig.refreshThresholdPercent}%
  `.trim();
}

/**
 * Session timeout utilities
 */
export class SessionTimeoutManager {
  /**
   * Check if token should be refreshed based on sliding window
   */
  static shouldRefreshToken(tokenIssuedAt: Date, tokenExpiry: Date): boolean {
    const now = Date.now();
    const issuedTime = tokenIssuedAt.getTime();
    const expiryTime = tokenExpiry.getTime();
    
    const totalLifetime = expiryTime - issuedTime;
    const elapsed = now - issuedTime;
    const percentExpired = (elapsed / totalLifetime) * 100;
    
    return percentExpired >= sessionConfig.refreshThresholdPercent;
  }
  
  /**
   * Check if session has exceeded absolute timeout
   */
  static hasExceededAbsoluteTimeout(sessionCreatedAt: Date): boolean {
    const now = Date.now();
    const created = sessionCreatedAt.getTime();
    const elapsed = now - created;
    
    return elapsed >= (sessionConfig.absoluteSessionTimeout * 1000);
  }
  
  /**
   * Check if session is inactive
   */
  static isSessionInactive(lastActivityAt: Date): boolean {
    const now = Date.now();
    const lastActivity = lastActivityAt.getTime();
    const elapsed = now - lastActivity;
    
    return elapsed >= (sessionConfig.inactivityTimeout * 1000);
  }
  
  /**
   * Calculate remaining time until absolute timeout
   */
  static getRemainingAbsoluteTime(sessionCreatedAt: Date): number {
    const now = Date.now();
    const created = sessionCreatedAt.getTime();
    const elapsed = now - created;
    const remaining = (sessionConfig.absoluteSessionTimeout * 1000) - elapsed;
    
    return Math.max(0, remaining);
  }
  
  /**
   * Calculate remaining time until inactivity timeout
   */
  static getRemainingInactivityTime(lastActivityAt: Date): number {
    const now = Date.now();
    const lastActivity = lastActivityAt.getTime();
    const elapsed = now - lastActivity;
    const remaining = (sessionConfig.inactivityTimeout * 1000) - elapsed;
    
    return Math.max(0, remaining);
  }
  
  /**
   * Get session expiry warning time (5 minutes before expiry)
   */
  static getExpiryWarningTime(): number {
    return 5 * 60 * 1000; // 5 minutes in milliseconds
  }
  
  /**
   * Check if session is in warning period
   */
  static isInWarningPeriod(sessionCreatedAt: Date): boolean {
    const remaining = this.getRemainingAbsoluteTime(sessionCreatedAt);
    return remaining > 0 && remaining <= this.getExpiryWarningTime();
  }
}

/**
 * Log session configuration on startup
 */
export function logSessionConfig(): void {
  logger.info("Session configuration loaded:");
  logger.info(getSessionConfigSummary());
  
  if (sessionConfig.accessTokenTTL > 3600) {
    logger.warn("Access token TTL exceeds 1 hour - consider reducing for better security");
  }
  
  if (sessionConfig.absoluteSessionTimeout > 86400) {
    logger.warn("Absolute session timeout exceeds 24 hours - consider reducing");
  }
}

export default sessionConfig;