/**
 * Cache Configuration Module
 * 
 * Centralized cache TTL configuration for security optimization
 * Implements dynamic cache expiration and cleanup automation
 */

export interface CacheTTLConfig {
  // Authentication cache TTLs (security-critical)
  authVerification: number;      // Fast auth checks
  sessionData: number;           // Full session data
  refreshToken: number;          // Refresh token validation
  
  // Health and monitoring cache TTLs
  healthCheck: number;           // Backend health status
  
  // Security-enhanced TTLs for critical operations
  securityCritical: number;      // Maximum TTL for security-critical operations
  
  // Cache cleanup intervals
  cleanupInterval: number;       // How often to check for expired entries
  expiredGracePeriod: number;    // Grace period before hard cleanup
}

export interface DynamicCacheConfig {
  // Dynamic expiration based on events
  logoutEventTTL: number;        // TTL override after logout events
  suspiciousActivityTTL: number; // TTL for suspicious activity
  accountSwitchTTL: number;      // TTL during account switching
  
  // Cleanup automation settings
  autoCleanupEnabled: boolean;   // Enable automatic cleanup
  maxCacheSize: number;          // Maximum cache entries before cleanup
  cleanupThreshold: number;      // Percentage threshold for cleanup trigger
}

/**
 * Security-optimized cache TTL configuration
 * Implements requirement 4.1: TTL not exceeding 30 seconds for security-critical operations
 */
export const CACHE_TTL_CONFIG: CacheTTLConfig = {
  // Security-critical authentication operations (increased for login stability)
  authVerification: 1800,        // 30 minutes for auth verification (increased for stability)
  securityCritical: 30,          // 30 seconds maximum for security-critical operations
  
  // Session data with balanced security and performance
  sessionData: 1800,             // 30 minutes for full session data (increased for stability)
  refreshToken: 3600,            // 1 hour for refresh token validation
  
  // Health monitoring (less security-critical)
  healthCheck: 60,               // 1 minute for health checks
  
  // Cache maintenance
  cleanupInterval: 300,          // Check for expired entries every 5 minutes
  expiredGracePeriod: 60,        // 60 seconds grace period before hard cleanup
};

/**
 * Dynamic cache configuration for event-based expiration
 * Implements requirement 4.2: Dynamic cache expiration based on logout events
 */
export const DYNAMIC_CACHE_CONFIG: DynamicCacheConfig = {
  // Event-based TTL overrides
  logoutEventTTL: 0,             // Immediate expiration on logout (requirement 4.2)
  suspiciousActivityTTL: 5,      // 5 seconds for suspicious activity
  accountSwitchTTL: 0,           // Immediate expiration during account switching
  
  // Cleanup automation (requirement 4.3)
  autoCleanupEnabled: true,      // Enable automatic cleanup
  maxCacheSize: 8000,            // Maximum entries before forced cleanup
  cleanupThreshold: 80,          // Cleanup when 80% full
};

/**
 * Get TTL based on operation type and current security context
 */
export function getSecurityOptimizedTTL(
  operationType: 'auth' | 'session' | 'refresh' | 'health' | 'critical',
  securityContext?: {
    isLogoutEvent?: boolean;
    isSuspiciousActivity?: boolean;
    isAccountSwitch?: boolean;
  }
): number {
  // Handle dynamic expiration based on security events (requirement 4.2)
  if (securityContext?.isLogoutEvent || securityContext?.isAccountSwitch) {
    return DYNAMIC_CACHE_CONFIG.logoutEventTTL; // Immediate expiration
  }
  
  if (securityContext?.isSuspiciousActivity) {
    return DYNAMIC_CACHE_CONFIG.suspiciousActivityTTL;
  }
  
  // Return standard TTL based on operation type
  switch (operationType) {
    case 'auth':
      return CACHE_TTL_CONFIG.authVerification;
    case 'critical':
      return CACHE_TTL_CONFIG.securityCritical;
    case 'session':
      return CACHE_TTL_CONFIG.sessionData;
    case 'refresh':
      return CACHE_TTL_CONFIG.refreshToken;
    case 'health':
      return CACHE_TTL_CONFIG.healthCheck;
    default:
      return CACHE_TTL_CONFIG.authVerification; // Default to auth TTL for stability
  }
}

/**
 * Calculate cache expiration timestamp with security optimization
 */
export function calculateCacheExpiration(
  operationType: 'auth' | 'session' | 'refresh' | 'health' | 'critical',
  securityContext?: {
    isLogoutEvent?: boolean;
    isSuspiciousActivity?: boolean;
    isAccountSwitch?: boolean;
  }
): number {
  const ttlSeconds = getSecurityOptimizedTTL(operationType, securityContext);
  return Date.now() + (ttlSeconds * 1000);
}

/**
 * Check if cache entry should be considered expired based on security rules
 */
export function isSecurityExpired(
  cacheEntry: { exp: number; created?: number },
  operationType: 'auth' | 'session' | 'refresh' | 'health' | 'critical'
): boolean {
  const now = Date.now();
  
  // Standard expiration check
  if (cacheEntry.exp <= now) {
    return true;
  }
  
  // Additional security check for auth operations
  if (operationType === 'auth' || operationType === 'critical') {
    const maxAge = CACHE_TTL_CONFIG.securityCritical * 1000; // Convert to milliseconds
    const created = cacheEntry.created || (cacheEntry.exp - (CACHE_TTL_CONFIG.authVerification * 1000));
    
    if (now - created > maxAge) {
      return true; // Expired due to security age limit
    }
  }
  
  return false;
}

/**
 * Get cache cleanup configuration
 */
export function getCacheCleanupConfig() {
  return {
    enabled: DYNAMIC_CACHE_CONFIG.autoCleanupEnabled,
    interval: CACHE_TTL_CONFIG.cleanupInterval * 1000, // Convert to milliseconds
    maxSize: DYNAMIC_CACHE_CONFIG.maxCacheSize,
    threshold: DYNAMIC_CACHE_CONFIG.cleanupThreshold,
    gracePeriod: CACHE_TTL_CONFIG.expiredGracePeriod * 1000, // Convert to milliseconds
  };
}