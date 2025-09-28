/**
 * Cache TTL Optimization Tests
 * 
 * Tests for requirement 4.1, 4.2, and 4.3 implementation
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { 
  CACHE_TTL_CONFIG, 
  DYNAMIC_CACHE_CONFIG,
  getSecurityOptimizedTTL,
  calculateCacheExpiration,
  isSecurityExpired 
} from '../config/cacheConfig.js';
import { SessionService } from '../services/sessionService.js';
import { cacheCleanupService } from '../services/cacheCleanupService.js';

describe('Cache TTL Optimization', () => {
  
  describe('Requirement 4.1: Security-optimized TTL settings', () => {
    
    it('should not exceed 30 seconds for security-critical operations', () => {
      const authTTL = getSecurityOptimizedTTL('auth');
      const criticalTTL = getSecurityOptimizedTTL('critical');
      
      expect(authTTL).toBeLessThanOrEqual(30);
      expect(criticalTTL).toBeLessThanOrEqual(30);
      expect(CACHE_TTL_CONFIG.securityCritical).toBeLessThanOrEqual(30);
    });
    
    it('should use reduced TTL for auth verification', () => {
      const authTTL = getSecurityOptimizedTTL('auth');
      
      // Should be reduced from previous 30 seconds to 15 seconds
      expect(authTTL).toBe(15);
      expect(CACHE_TTL_CONFIG.authVerification).toBe(15);
    });
    
    it('should use security-optimized TTL for session data', () => {
      const sessionTTL = getSecurityOptimizedTTL('session');
      
      // Should be reduced from 30 minutes (1800s) to 5 minutes (300s)
      expect(sessionTTL).toBe(300);
      expect(CACHE_TTL_CONFIG.sessionData).toBe(300);
    });
    
  });
  
  describe('Requirement 4.2: Dynamic cache expiration based on logout events', () => {
    
    it('should return immediate expiration (TTL=0) for logout events', () => {
      const logoutTTL = getSecurityOptimizedTTL('auth', { isLogoutEvent: true });
      const accountSwitchTTL = getSecurityOptimizedTTL('session', { isAccountSwitch: true });
      
      expect(logoutTTL).toBe(0);
      expect(accountSwitchTTL).toBe(0);
      expect(DYNAMIC_CACHE_CONFIG.logoutEventTTL).toBe(0);
    });
    
    it('should return reduced TTL for suspicious activity', () => {
      const suspiciousTTL = getSecurityOptimizedTTL('auth', { isSuspiciousActivity: true });
      
      expect(suspiciousTTL).toBe(5);
      expect(DYNAMIC_CACHE_CONFIG.suspiciousActivityTTL).toBe(5);
    });
    
    it('should calculate immediate expiration for logout events', () => {
      const logoutExpiration = calculateCacheExpiration('auth', { isLogoutEvent: true });
      const now = Date.now();
      
      // Should expire immediately (within 1ms tolerance)
      expect(logoutExpiration).toBeLessThanOrEqual(now + 1);
    });
    
    it('should detect security expiration for auth operations', () => {
      const now = Date.now();
      const oldCacheEntry = {
        exp: now + 10000, // Still valid by standard expiration
        created: now - 35000 // But older than security limit (30s)
      };
      
      const isExpired = isSecurityExpired(oldCacheEntry, 'auth');
      expect(isExpired).toBe(true);
    });
    
  });
  
  describe('Requirement 4.3: Cache cleanup automation', () => {
    
    it('should have cleanup automation enabled by default', () => {
      expect(DYNAMIC_CACHE_CONFIG.autoCleanupEnabled).toBe(true);
    });
    
    it('should have reasonable cleanup configuration', () => {
      expect(CACHE_TTL_CONFIG.cleanupInterval).toBe(60); // 1 minute
      expect(DYNAMIC_CACHE_CONFIG.maxCacheSize).toBe(8000);
      expect(DYNAMIC_CACHE_CONFIG.cleanupThreshold).toBe(80); // 80%
    });
    
    it('should provide cache cleanup service instance', () => {
      expect(cacheCleanupService).toBeDefined();
      expect(typeof cacheCleanupService.startAutomatedCleanup).toBe('function');
      expect(typeof cacheCleanupService.performCleanup).toBe('function');
    });
    
  });
  
  describe('SessionService integration', () => {
    
    it('should provide cache TTL optimization methods', () => {
      expect(typeof SessionService.optimizeCacheTTLForSecurity).toBe('function');
      expect(typeof SessionService.invalidateCacheOnLogoutEvent).toBe('function');
      expect(typeof SessionService.startCacheCleanupAutomation).toBe('function');
    });
    
    it('should provide cache health monitoring', () => {
      expect(typeof SessionService.checkCacheHealth).toBe('function');
      expect(typeof SessionService.getCacheCleanupStats).toBe('function');
      expect(typeof SessionService.forceCleanupExpiredEntries).toBe('function');
    });
    
  });
  
});

describe('Cache Configuration Validation', () => {
  
  it('should have all required TTL configurations', () => {
    expect(CACHE_TTL_CONFIG.authVerification).toBeDefined();
    expect(CACHE_TTL_CONFIG.sessionData).toBeDefined();
    expect(CACHE_TTL_CONFIG.refreshToken).toBeDefined();
    expect(CACHE_TTL_CONFIG.healthCheck).toBeDefined();
    expect(CACHE_TTL_CONFIG.securityCritical).toBeDefined();
  });
  
  it('should have all required dynamic configurations', () => {
    expect(DYNAMIC_CACHE_CONFIG.logoutEventTTL).toBeDefined();
    expect(DYNAMIC_CACHE_CONFIG.suspiciousActivityTTL).toBeDefined();
    expect(DYNAMIC_CACHE_CONFIG.accountSwitchTTL).toBeDefined();
    expect(DYNAMIC_CACHE_CONFIG.autoCleanupEnabled).toBeDefined();
  });
  
  it('should have security-compliant TTL values', () => {
    // All security-critical TTLs should be <= 30 seconds
    expect(CACHE_TTL_CONFIG.authVerification).toBeLessThanOrEqual(30);
    expect(CACHE_TTL_CONFIG.securityCritical).toBeLessThanOrEqual(30);
    
    // Dynamic expiration should be immediate for security events
    expect(DYNAMIC_CACHE_CONFIG.logoutEventTTL).toBe(0);
    expect(DYNAMIC_CACHE_CONFIG.accountSwitchTTL).toBe(0);
  });
  
});