/**
 * Session Service Configuration
 */

import NodeCache from "node-cache";
import { 
  CACHE_TTL_CONFIG, 
  DYNAMIC_CACHE_CONFIG
} from '../../../../config/cacheConfig.js';

// Configuration constants
export const SESSION_CLEANUP_CONFIG = {
  INACTIVE_SESSION_THRESHOLD_HOURS: 24, // Hours of inactivity before session is eligible for cleanup
  EXPIRED_SESSION_GRACE_PERIOD_MINUTES: 5, // Grace period for expired sessions
};

export const MAX_AUDIT_ENTRIES = 1000;

// Session cache with security-optimized TTL strategies
export const sessionCache = new NodeCache({
  stdTTL: CACHE_TTL_CONFIG.sessionData, // 5 minutes (reduced from 30 for security)
  checkperiod: CACHE_TTL_CONFIG.cleanupInterval, // Check for expired keys every minute
  useClones: false, // Better performance for objects
  maxKeys: DYNAMIC_CACHE_CONFIG.maxCacheSize, // Configurable limit
  deleteOnExpire: true, // Auto cleanup
});

// Short-lived cache for frequently accessed sessions (auth verification)
export const authCache = new NodeCache({
  stdTTL: CACHE_TTL_CONFIG.authVerification, // 15 seconds for auth verification (reduced from 30)
  checkperiod: CACHE_TTL_CONFIG.cleanupInterval, // Check every minute
  useClones: false,
  maxKeys: Math.floor(DYNAMIC_CACHE_CONFIG.maxCacheSize * 0.6), // 60% of max for auth cache
  deleteOnExpire: true,
});