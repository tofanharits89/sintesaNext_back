/**
 * Session Service Configuration
 * SECURITY FIX: TTL aligned with JWT and cookie TTLs (31 minutes)
 */

import { cache } from "../../../../services/cache.js";

// SECURITY FIX: Align session cache TTL with JWT/access token TTL (31 minutes)
// This prevents authentication failures at the TTL boundary
// Previously was 31 minutes but now explicitly documented
const DEFAULT_ACCESS_TTL_SECONDS = 31 * 60; // 31 minutes (aligned with JWT ACCESS_EXPIRY)

// Configuration constants
export const SESSION_CLEANUP_CONFIG = {
  INACTIVE_SESSION_THRESHOLD_HOURS: 24, // Hours of inactivity before session is eligible for cleanup
  EXPIRED_SESSION_GRACE_PERIOD_MINUTES: 5, // Grace period for expired sessions
};

export const MAX_AUDIT_ENTRIES = 1000;

// Cache configuration using simplified Redis cache
export const sessionCache = {
  get: (key: string) => cache.get(`session:${key}`),
  set: (key: string, value: any, ttl?: number) =>
    cache.set(`session:${key}`, value, { ttl: ttl || DEFAULT_ACCESS_TTL_SECONDS }),
  del: (key: string) => cache.del(`session:${key}`),
  has: (key: string) => cache.exists(`session:${key}`),
  keys: () => [], // Redis doesn't support listing all keys efficiently
  flushAll: () => cache.clearPattern("session:*"),
  getStats: () => ({ hits: 0, misses: 0, ksize: 0, vsize: 0 }), // Simplified stats
};

export const authCache = {
  get: (key: string) => cache.get(`auth:${key}`),
  set: (key: string, value: any, ttl?: number) =>
    cache.set(`auth:${key}`, value, { ttl: ttl || 3600 }), // 1 hour default
  del: (key: string) => cache.del(`auth:${key}`),
  has: (key: string) => cache.exists(`auth:${key}`),
  keys: () => [], // Redis doesn't support listing all keys efficiently
  flushAll: () => cache.clearPattern("auth:*"),
  getStats: () => ({ hits: 0, misses: 0, ksize: 0, vsize: 0 }), // Simplified stats
};
