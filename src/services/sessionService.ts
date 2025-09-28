/**
 * Session Management Service
 *
 * Provides optimized session management with cleanup, caching, and performance improvements.
 */

import { Session, User } from "../models/index.js";
import { sha256Hex } from "../utils/tokenHash.js";
import { Op } from "sequelize";
import logger from "../config/logger.js";
import NodeCache from "node-cache";
import { getSocketInstance } from "../socket/socket.handlers.js";
import { 
  CACHE_TTL_CONFIG, 
  DYNAMIC_CACHE_CONFIG,
  getSecurityOptimizedTTL,
  calculateCacheExpiration,
  isSecurityExpired,
  getCacheCleanupConfig
} from "../config/cacheConfig.js";
import { cacheCleanupService } from "./cacheCleanupService.js";

// Types
interface SessionCacheStats {
  hits: number;
  misses: number;
  sets: number;
  deletes: number;
}

interface SessionStats {
  database: {
    total: string;
    active: string;
    valid: string;
  };
  cache: {
    keys: number;
    stats: SessionCacheStats;
  };
}

interface CleanupResult {
  cleaned: number;
}

interface DeleteResult {
  deleted: number;
}

interface CacheKeyFormat {
  sessionKey: string; // Format: "session:token:{tokenHash}"
  authKey: string;    // Format: "auth:{tokenHash}"
  userKey: string;    // Format: "user:{userId}"
  refreshKey: string; // Format: "session:refresh:{refreshHash}"
}

interface CacheInvalidationEvent {
  type: 'logout' | 'session_expired' | 'user_disabled';
  userId: string;
  sessionId?: string;
  tokenHash?: string;
  timestamp: string;
}

// Session cache with security-optimized TTL strategies
const sessionCache = new NodeCache({
  stdTTL: CACHE_TTL_CONFIG.sessionData, // 5 minutes (reduced from 30 for security)
  checkperiod: CACHE_TTL_CONFIG.cleanupInterval, // Check for expired keys every minute
  useClones: false, // Better performance for objects
  maxKeys: DYNAMIC_CACHE_CONFIG.maxCacheSize, // Configurable limit
  deleteOnExpire: true, // Auto cleanup
});

// Short-lived cache for frequently accessed sessions (auth verification)
const authCache = new NodeCache({
  stdTTL: CACHE_TTL_CONFIG.authVerification, // 15 seconds for auth verification (reduced from 30)
  checkperiod: CACHE_TTL_CONFIG.cleanupInterval, // Check every minute
  useClones: false,
  maxKeys: Math.floor(DYNAMIC_CACHE_CONFIG.maxCacheSize * 0.6), // 60% of max for auth cache
  deleteOnExpire: true,
});

// Configuration constants
const SESSION_CLEANUP_CONFIG = {
  INACTIVE_SESSION_THRESHOLD_HOURS: 24, // Hours of inactivity before session is eligible for cleanup
  EXPIRED_SESSION_GRACE_PERIOD_MINUTES: 5, // Grace period for expired sessions
};

// Cache statistics with enhanced tracking
let cacheStats: SessionCacheStats = {
  hits: 0,
  misses: 0,
  sets: 0,
  deletes: 0,
};

// Cache operation audit trail
interface CacheAuditEntry {
  timestamp: string;
  operation: 'get' | 'set' | 'delete' | 'invalidate' | 'clear';
  cacheType: 'session' | 'auth' | 'both';
  key?: string;
  userId?: string;
  sessionId?: string;
  success: boolean;
  duration?: number;
  metadata?: any;
}

// In-memory audit trail (limited size for performance)
const cacheAuditTrail: CacheAuditEntry[] = [];
const MAX_AUDIT_ENTRIES = 1000;

// Cache performance metrics
interface CachePerformanceMetrics {
  totalOperations: number;
  averageResponseTime: number;
  hitRate: number;
  errorRate: number;
  lastResetTime: string;
}

let performanceMetrics: CachePerformanceMetrics = {
  totalOperations: 0,
  averageResponseTime: 0,
  hitRate: 0,
  errorRate: 0,
  lastResetTime: new Date().toISOString()
};

// Helper function to add audit entry
function addCacheAuditEntry(entry: Omit<CacheAuditEntry, 'timestamp'>): void {
  const auditEntry: CacheAuditEntry = {
    ...entry,
    timestamp: new Date().toISOString()
  };
  
  cacheAuditTrail.push(auditEntry);
  
  // Keep audit trail size manageable
  if (cacheAuditTrail.length > MAX_AUDIT_ENTRIES) {
    cacheAuditTrail.shift();
  }
  
  // Log cache operations in debug mode
  if (process.env.LOG_LEVEL === 'debug' || process.env.DEBUG_CACHE === '1') {
    logger.debug(`Cache operation: ${entry.operation}`, {
      cacheType: entry.cacheType,
      key: entry.key,
      userId: entry.userId,
      sessionId: entry.sessionId,
      success: entry.success,
      duration: entry.duration,
      metadata: entry.metadata
    });
  }
}

// Helper function to track cache performance
function trackCachePerformance(operation: string, startTime: number, success: boolean): void {
  const duration = Date.now() - startTime;
  performanceMetrics.totalOperations++;
  
  // Update average response time (rolling average)
  performanceMetrics.averageResponseTime = 
    (performanceMetrics.averageResponseTime * (performanceMetrics.totalOperations - 1) + duration) / 
    performanceMetrics.totalOperations;
  
  // Update hit rate
  if (operation === 'get') {
    const totalGets = cacheStats.hits + cacheStats.misses;
    performanceMetrics.hitRate = totalGets > 0 ? (cacheStats.hits / totalGets) * 100 : 0;
  }
  
  // Update error rate
  if (!success) {
    performanceMetrics.errorRate = 
      (performanceMetrics.errorRate * (performanceMetrics.totalOperations - 1) + 1) / 
      performanceMetrics.totalOperations;
  }
}

// Helper: disconnect all sockets for a user
async function disconnectUserSocketsImpl(
  userId: string,
  reason: string = "SESSION_REVOKED",
): Promise<boolean> {
  try {
    const io = getSocketInstance?.();
    if (!io) {
      logger.warn("Socket.IO not initialized; cannot disconnect user sockets");
      return false;
    }

    const allSockets = Array.from(io.sockets.sockets.values());
    const userSockets = allSockets.filter((s: any) => s?.user?.id === userId);

    if (userSockets.length === 0) {
      logger.debug(`No active sockets to disconnect for user ${userId}`);
      return true;
    }

    for (const socket of userSockets) {
      try {
        // Notify client with a dedicated event before disconnecting
        (socket as any).emit("session:expired", {
          userId,
          reason,
          message: "Session revoked",
        });
        // Then force disconnect
        (socket as any).disconnect(true);
      } catch (e: any) {
        logger.warn(
          `Failed to disconnect socket ${(socket as any).id} for user ${userId}: ${e.message}`,
        );
      }
    }

    logger.info(`Disconnected ${userSockets.length} socket(s) for user ${userId} due to ${reason}`);
    return true;
  } catch (error: any) {
    logger.error(`disconnectUserSockets error for user ${userId}: ${error.message}`);
    return false;
  }
}

/**
 * Session Service Class
 */
export class SessionService {
  /**
   * Fast auth verification with short-lived cache (30s TTL)
   * Used for frequent auth checks without full session data
   */
  static async verifyAuthToken(
    token: string,
  ): Promise<{ valid: boolean; userId?: string; role?: string }> {
    const startTime = Date.now();
    const tokenHash = sha256Hex(token);
    const keys = this.generateCacheKeys(tokenHash);
    
    // Bypass check: if a logout event recently set a bypass for this token, short-circuit
    try {
      const tokenBypass = sessionCache.get<any>(`bypass:token:${tokenHash}`);
      if (tokenBypass?.bypassed) {
        logger.debug("[Auth Bypass] Token bypass active for auth verification", {
          tokenHash: tokenHash.substring(0, 8) + '...',
          reason: tokenBypass?.reason,
        });
        trackCachePerformance('get', startTime, true);
        return { valid: false };
      }
    } catch {}
    
    try {
      // Check short-lived auth cache first with security expiration check
      let authResult = authCache.get<any>(keys.authKey);
      if (authResult) {
        // Additional security expiration check for auth operations
        if (!isSecurityExpired(authResult, 'auth')) {
          // User-level bypass check (e.g., logout without tokenHash)
          try {
            if (authResult?.userId) {
              const userBypass = sessionCache.get<any>(`bypass:user:${authResult.userId}`);
              if (userBypass?.bypassed) {
                // Evict cached auth and treat as invalid
                authCache.del(keys.authKey);
                addCacheAuditEntry({
                  operation: 'invalidate',
                  cacheType: 'auth',
                  key: keys.authKey,
                  userId: authResult.userId,
                  success: true,
                  metadata: { reason: 'logout_user_bypass' }
                });
                trackCachePerformance('get', startTime, true);
                return { valid: false };
              }
            }
          } catch {}
          cacheStats.hits++;
          
          // Log cache hit
          addCacheAuditEntry({
            operation: 'get',
            cacheType: 'auth',
            key: keys.authKey,
            userId: authResult.userId,
            success: true,
            duration: Date.now() - startTime,
            metadata: { hit: true, valid: authResult.valid, securityChecked: true }
          });
          
          trackCachePerformance('get', startTime, true);
          return authResult;
        } else {
          // Cache entry expired due to security rules, remove it
          authCache.del(keys.authKey);
          logger.debug('Auth cache entry expired due to security rules', {
            key: keys.authKey,
            userId: authResult.userId
          });
        }
      }

      cacheStats.misses++;

      // Log cache miss
      addCacheAuditEntry({
        operation: 'get',
        cacheType: 'auth',
        key: keys.authKey,
        success: true,
        duration: Date.now() - startTime,
        metadata: { hit: false }
      });

      // Quick database check for auth verification only
      const session = await Session.findOne({
        where: {
          token_hash: tokenHash,
          is_active: true,
          expires_at: { [Op.gt]: new Date() },
        },
        include: [
          {
            model: User,
            as: "user",
            attributes: ["id", "role", "status"],
          },
        ],
      });

      const s: any = session as any;
      const result = {
        valid: !!(s && s.user && s.user.status === "active"),
        userId: s?.user?.id,
        role: s?.user?.role,
      };

      // User-level bypass check post-DB fetch
      try {
        if (result.userId) {
          const userBypass = sessionCache.get<any>(`bypass:user:${result.userId}`);
          if (userBypass?.bypassed) {
            addCacheAuditEntry({
              operation: 'invalidate',
              cacheType: 'auth',
              key: keys.authKey,
              userId: result.userId,
              success: true,
              metadata: { reason: 'logout_user_bypass_db' }
            });
            trackCachePerformance('get', startTime, true);
            return { valid: false };
          }
        }
      } catch {}

      // Cache auth result with security-optimized TTL
      const authTTL = getSecurityOptimizedTTL('auth');
      const enhancedResult = {
        ...result,
        created: Date.now(),
        exp: calculateCacheExpiration('auth')
      };
      
      authCache.set(keys.authKey, enhancedResult, authTTL);
      cacheStats.sets++;

      // Log cache set operation
      addCacheAuditEntry({
        operation: 'set',
        cacheType: 'auth',
        key: keys.authKey,
        userId: result.userId,
        success: true,
        duration: Date.now() - startTime,
        metadata: { ttl: authTTL, valid: result.valid, securityOptimized: true }
      });

      trackCachePerformance('set', startTime, true);
      return result;
    } catch (error: any) {
      // Log cache operation error
      addCacheAuditEntry({
        operation: 'get',
        cacheType: 'auth',
        key: keys.authKey,
        success: false,
        duration: Date.now() - startTime,
        metadata: { error: error.message }
      });
      
      trackCachePerformance('get', startTime, false);
      logger.error(`Error verifying auth token: ${error.message}`, {
        tokenHash: tokenHash.substring(0, 8) + '...',
        duration: Date.now() - startTime
      });
      return { valid: false };
    }
  }

  /**
   * Get session by token with caching
   */
  static async getSessionByToken(token: string): Promise<any> {
    const startTime = Date.now();
    const tokenHash = sha256Hex(token);
    const keys = this.generateCacheKeys(tokenHash);
    
    // Bypass check: honor logout bypass flags before consulting cache/DB
    try {
      const tokenBypass = sessionCache.get<any>(`bypass:token:${tokenHash}`);
      if (tokenBypass?.bypassed) {
        logger.info(`[Cache Debug] Session bypass active for token; skipping cache/DB lookup`, {
          tokenHash: tokenHash.substring(0, 8) + '...',
          expires: tokenBypass?.exp,
        });
        // Record audit for bypass
        addCacheAuditEntry({
          operation: 'invalidate',
          cacheType: 'both',
          key: keys.sessionKey,
          success: true,
          metadata: { reason: 'logout_bypass', bypass: true }
        });
        trackCachePerformance('get', startTime, true);
        return null;
      }
    } catch {}
    
    try {
      // Try cache first with security expiration check
      let session = sessionCache.get<any>(keys.sessionKey);
      if (session) {
        logger.info(`[Cache Debug] Session found in cache: sessionKey=${keys.sessionKey}, sessionId=${session?.id}, isActive=${session?.is_active}, tokenHash=${tokenHash.substring(0, 8)}..., userId=${session?.user?.id}`);
        
        // Additional security expiration check for session operations
        if (!isSecurityExpired(session, 'session')) {
          // User-level bypass check (logout without tokenHash)
          try {
            const uid = session?.user?.id;
            if (uid) {
              const userBypass = sessionCache.get<any>(`bypass:user:${uid}`);
              if (userBypass?.bypassed) {
                // Evict cached session and treat as invalid
                sessionCache.del(keys.sessionKey);
                addCacheAuditEntry({
                  operation: 'invalidate',
                  cacheType: 'session',
                  key: keys.sessionKey,
                  userId: uid,
                  sessionId: session?.id,
                  success: true,
                  metadata: { reason: 'logout_user_bypass' }
                });
                trackCachePerformance('get', startTime, true);
                return null;
              }
            }
          } catch {}
          cacheStats.hits++;
          
          // Log cache hit
          addCacheAuditEntry({
            operation: 'get',
            cacheType: 'session',
            key: keys.sessionKey,
            userId: session?.user?.id,
            sessionId: session?.id,
            success: true,
            duration: Date.now() - startTime,
            metadata: { hit: true, hasUser: !!session?.user, securityChecked: true, isActive: session?.is_active }
          });
          
          trackCachePerformance('get', startTime, true);
          logger.debug(`Session cache hit for token hash lookup`);
          return session;
        } else {
          // Cache entry expired due to security rules, remove it
          sessionCache.del(keys.sessionKey);
          logger.debug('Session cache entry expired due to security rules', {
            key: keys.sessionKey,
            sessionId: session?.id
          });
        }
      } else {
        logger.info(`[Cache Debug] Session NOT found in cache, checking database: sessionKey=${keys.sessionKey}, tokenHash=${tokenHash.substring(0, 8)}...`);
      }

      cacheStats.misses++;

      // Log cache miss
      addCacheAuditEntry({
        operation: 'get',
        cacheType: 'session',
        key: keys.sessionKey,
        success: true,
        duration: Date.now() - startTime,
        metadata: { hit: false }
      });

      // Fetch from database by token hash if column exists; fallback to raw token
      session = await Session.findOne({
        where: {
          [Op.and]: [
            // Query by token hash only (raw token column may be dropped post-migration)
            { token_hash: tokenHash },
            { is_active: true },
            { expires_at: { [Op.gt]: new Date() } },
          ],
        },
        include: [
          {
            model: User,
            as: "user",
            attributes: [
              "id",
              "username",
              "name",
              "email",
              "role",
              "status",
              // common location/limits used in UI mapping
              "kd_kanwil",
              "nm_kanwil",
              "kd_kppn",
              "nm_kppn",
              "limit_kode_ba",
            ],
          },
        ],
      });

      logger.info(`[Cache Debug] Database query result: session=${!!session}, sessionId=${session?.id}, isActive=${session?.is_active}, tokenHash=${tokenHash.substring(0, 8)}...`);

      if (session) {
        // User-level bypass check after DB fetch
        try {
          const uid = (session as any)?.user?.id;
          if (uid) {
            const userBypass = sessionCache.get<any>(`bypass:user:${uid}`);
            if (userBypass?.bypassed) {
              addCacheAuditEntry({
                operation: 'invalidate',
                cacheType: 'session',
                key: keys.sessionKey,
                userId: uid,
                sessionId: (session as any)?.id,
                success: true,
                metadata: { reason: 'logout_user_bypass_db' }
              });
              trackCachePerformance('set', startTime, true);
              return null;
            }
          }
        } catch {}
        // Cache the session with security-optimized TTL
        const sessionTTL = getSecurityOptimizedTTL('session');
        const enhancedSession = {
          ...session.toJSON(),
          created: Date.now(),
          exp: calculateCacheExpiration('session')
        };
        
        sessionCache.set(keys.sessionKey, enhancedSession, sessionTTL);
        cacheStats.sets++;
        
        // Log cache set operation
        addCacheAuditEntry({
          operation: 'set',
          cacheType: 'session',
          key: keys.sessionKey,
          userId: session?.user?.id,
          sessionId: session?.id,
          success: true,
          duration: Date.now() - startTime,
          metadata: { ttl: sessionTTL, fromDatabase: true, securityOptimized: true }
        });
        
        trackCachePerformance('set', startTime, true);
        logger.info(`[Cache Debug] Session re-cached from database: sessionId=${session?.id}, isActive=${session?.is_active}, TTL=${sessionTTL}s`);
      } else {
        logger.info(`[Cache Debug] No session found in database for token ${tokenHash.substring(0, 8)}...`);
      }

      return session;
    } catch (error: any) {
      // Log cache operation error
      addCacheAuditEntry({
        operation: 'get',
        cacheType: 'session',
        key: keys.sessionKey,
        success: false,
        duration: Date.now() - startTime,
        metadata: { error: error.message }
      });
      
      trackCachePerformance('get', startTime, false);
      logger.error(`Error getting session by token: ${error.message}`, {
        tokenHash: tokenHash.substring(0, 8) + '...',
        duration: Date.now() - startTime
      });
      throw error;
    }
  }

  /**
   * Get session by refresh token with caching
   */
  static async getSessionByRefreshToken(refreshToken: string): Promise<any> {
    try {
      const refreshHash = sha256Hex(refreshToken);
      const keys = this.generateCacheKeys(undefined, refreshHash);

      // Try cache first
      let session = sessionCache.get<any>(keys.refreshKey);
      if (session) {
        // User-level bypass: prevent using cached refresh sessions post-logout
        try {
          const uid = (session as any)?.user?.id;
          if (uid) {
            const userBypass = sessionCache.get<any>(`bypass:user:${uid}`);
            if (userBypass?.bypassed) {
              sessionCache.del(keys.refreshKey);
              addCacheAuditEntry({
                operation: 'invalidate',
                cacheType: 'session',
                key: keys.refreshKey,
                userId: uid,
                success: true,
                metadata: { reason: 'logout_user_bypass_refresh' }
              });
              return null;
            }
          }
        } catch {}
        cacheStats.hits++;
        logger.debug(`Session cache hit for refresh token`);
        return session;
      }

      cacheStats.misses++;

      // Fetch from database by refresh token hash if column exists; fallback to raw token
      session = await Session.findOne({
        where: {
          [Op.and]: [
            {
              // Query by refresh token hash only (raw column may be dropped post-migration)
              refresh_token_hash: refreshHash,
            },
            { is_active: true },
          ],
        },
        include: [
          {
            model: User,
            as: "user",
            attributes: ["id", "username", "role", "status"],
          },
        ],
      });

      if (session) {
        // User-level bypass: if logout bypass is active, do not return or cache
        try {
          const uid = (session as any)?.user?.id;
          if (uid) {
            const userBypass = sessionCache.get<any>(`bypass:user:${uid}`);
            if (userBypass?.bypassed) {
              addCacheAuditEntry({
                operation: 'invalidate',
                cacheType: 'session',
                key: keys.refreshKey,
                userId: uid,
                success: true,
                metadata: { reason: 'logout_user_bypass_refresh_db' }
              });
              return null;
            }
          }
        } catch {}
        // Cache the session with 30-minute TTL (aligned with frontend)
        sessionCache.set(keys.refreshKey, session, 1800); // 30 minutes
        cacheStats.sets++;
        logger.debug(`Session cached for refresh token`);
      }

      return session;
    } catch (error: any) {
      logger.error(`Error getting session by refresh token: ${error.message}`);
      throw error;
    }
  }

  // Rate limiting for frontend cache invalidation
  private static lastInvalidationCall: Map<string, number> = new Map();
  private static readonly INVALIDATION_COOLDOWN = 1000; // 1 second cooldown

  /**
   * Notify frontend cache invalidation
   * This method coordinates with frontend cache clearing via API call
   */
  static async notifyFrontendCacheInvalidation(
    sessionKey: string, 
    userId?: string, 
    type: 'logout' | 'session_expired' | 'user_disabled' = 'logout'
  ): Promise<void> {
    try {
      // Rate limiting: prevent excessive calls for the same user
      const rateLimitKey = `${userId || 'unknown'}_${type}`;
      const now = Date.now();
      const lastCall = this.lastInvalidationCall.get(rateLimitKey);
      
      if (lastCall && (now - lastCall) < this.INVALIDATION_COOLDOWN) {
        logger.debug(`Frontend cache invalidation skipped due to rate limiting: ${sessionKey}`);
        return;
      }
      
      this.lastInvalidationCall.set(rateLimitKey, now);
      logger.debug(`Frontend cache invalidation requested for session key: ${sessionKey}`);
      
      // Get frontend URL from environment or use default
      const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
      const invalidationUrl = `${frontendUrl}/api/auth/invalidate-cache`;
      
      // Prepare request payload
      const payload = {
        sessionKey,
        userId,
        type,
        tokenHash: sessionKey,
        timestamp: new Date().toISOString()
      };
      
      // Make API call to frontend cache invalidation endpoint
      const response = await fetch(invalidationUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-request': 'true', // Mark as internal request
          'User-Agent': 'Backend-SessionService/1.0'
        },
        body: JSON.stringify(payload),
        // Add timeout to prevent hanging
        signal: AbortSignal.timeout(5000) // 5 second timeout
      });
      
      if (!response.ok) {
        const errorText = await response.text();
        logger.warn(`Frontend cache invalidation failed: ${response.status} - ${errorText}`);
        return;
      }
      
      const result = await response.json();
      if (result.success) {
        logger.info(`Frontend cache invalidation successful for session: ${sessionKey}`, {
          clearedKeys: result.clearedKeys?.length || 0
        });
      } else {
        logger.warn(`Frontend cache invalidation reported failure: ${result.error}`);
      }
      
    } catch (error: any) {
      // Log error but don't throw to avoid breaking the main logout flow
      if (error.name === 'TimeoutError') {
        logger.warn(`Frontend cache invalidation timeout for session: ${sessionKey}`);
      } else if (error.name === 'TypeError' && error.message.includes('fetch')) {
        logger.warn(`Frontend cache invalidation network error: ${error.message}`);
      } else {
        logger.error(`Error notifying frontend cache invalidation: ${error.message}`);
      }
    }
  }

  /**
   * Update session with comprehensive cache invalidation
   */
  static async updateSession(sessionId: string, updates: any): Promise<any> {
    try {
      const session = await Session.findByPk(sessionId);
      if (!session) {
        throw new Error("Session not found");
      }

      // Update session
      await session.update(updates);

      // Use comprehensive session cache invalidation
      await this.invalidateSessionCaches(sessionId);

      logger.debug(`Session updated and cache invalidated: ${sessionId}`);
      return session;
    } catch (error: any) {
      logger.error(`Error updating session: ${error.message}`);
      throw error;
    }
  }

  /**
   * Update session activity timestamp
   */
  static async updateSessionActivity(tokenOrHash: string): Promise<boolean> {
    try {
      const isHex64 = (s: string): boolean =>
        typeof s === "string" && s.length === 64 && /^[a-f0-9]+$/i.test(s);

      const tokenHash = isHex64(tokenOrHash) ? tokenOrHash : sha256Hex(tokenOrHash);
      const now = new Date();

      // Update last_activity in database
      const [updatedCount] = await Session.update(
        { last_activity: now },
        {
          where: {
            token_hash: tokenHash,
            is_active: true,
          },
        },
      );

      if (updatedCount > 0) {
        // Invalidate cache to ensure fresh data on next lookup using standardized method
        this.invalidateSessionCache(tokenHash);
        logger.debug(`Session activity updated for token hash`);
        return true;
      }

      return false;
    } catch (error: any) {
      logger.error(`Error updating session activity: ${error.message}`);
      return false;
    }
  }

  /**
   * Get cache statistics for monitoring
   */
  static getCacheStats(): { session: any; auth: any; stats: SessionCacheStats; performance: CachePerformanceMetrics } {
    return {
      session: {
        keys: sessionCache.keys().length,
        stats: sessionCache.getStats(),
      },
      auth: {
        keys: authCache.keys().length,
        stats: authCache.getStats(),
      },
      stats: cacheStats,
      performance: performanceMetrics,
    };
  }

  /**
   * Get cache audit trail for debugging
   */
  static getCacheAuditTrail(limit: number = 100): CacheAuditEntry[] {
    return cacheAuditTrail.slice(-limit);
  }

  /**
   * Get cache audit trail filtered by criteria
   */
  static getCacheAuditTrailFiltered(filters: {
    operation?: string;
    cacheType?: string;
    userId?: string;
    sessionId?: string;
    success?: boolean;
    since?: string;
  }, limit: number = 100): CacheAuditEntry[] {
    let filtered = cacheAuditTrail;

    if (filters.operation) {
      filtered = filtered.filter(entry => entry.operation === filters.operation);
    }
    if (filters.cacheType) {
      filtered = filtered.filter(entry => entry.cacheType === filters.cacheType);
    }
    if (filters.userId) {
      filtered = filtered.filter(entry => entry.userId === filters.userId);
    }
    if (filters.sessionId) {
      filtered = filtered.filter(entry => entry.sessionId === filters.sessionId);
    }
    if (filters.success !== undefined) {
      filtered = filtered.filter(entry => entry.success === filters.success);
    }
    if (filters.since) {
      const sinceDate = new Date(filters.since);
      filtered = filtered.filter(entry => new Date(entry.timestamp) >= sinceDate);
    }

    return filtered.slice(-limit);
  }

  /**
   * Reset cache performance metrics
   */
  static resetCacheMetrics(): void {
    performanceMetrics = {
      totalOperations: 0,
      averageResponseTime: 0,
      hitRate: 0,
      errorRate: 0,
      lastResetTime: new Date().toISOString()
    };
    
    cacheStats = {
      hits: 0,
      misses: 0,
      sets: 0,
      deletes: 0,
    };

    logger.info('Cache performance metrics reset');
  }

  /**
   * Generate cache health report
   */
  static generateCacheHealthReport(): {
    status: 'healthy' | 'warning' | 'critical';
    metrics: CachePerformanceMetrics;
    issues: string[];
    recommendations: string[];
  } {
    const issues: string[] = [];
    const recommendations: string[] = [];
    
    // Check hit rate
    if (performanceMetrics.hitRate < 50) {
      issues.push(`Low cache hit rate: ${performanceMetrics.hitRate.toFixed(2)}%`);
      recommendations.push('Consider increasing cache TTL or reviewing cache invalidation strategy');
    }
    
    // Check error rate
    if (performanceMetrics.errorRate > 5) {
      issues.push(`High cache error rate: ${performanceMetrics.errorRate.toFixed(2)}%`);
      recommendations.push('Investigate cache operation errors and improve error handling');
    }
    
    // Check response time
    if (performanceMetrics.averageResponseTime > 100) {
      issues.push(`High average response time: ${performanceMetrics.averageResponseTime.toFixed(2)}ms`);
      recommendations.push('Consider cache optimization or infrastructure improvements');
    }
    
    // Check cache size
    const sessionCacheSize = sessionCache.keys().length;
    const authCacheSize = authCache.keys().length;
    
    if (sessionCacheSize > 8000) {
      issues.push(`Session cache size approaching limit: ${sessionCacheSize}/10000`);
      recommendations.push('Consider reducing session cache TTL or implementing cache cleanup');
    }
    
    if (authCacheSize > 4000) {
      issues.push(`Auth cache size approaching limit: ${authCacheSize}/5000`);
      recommendations.push('Consider reducing auth cache TTL or implementing cache cleanup');
    }
    
    // Determine overall status
    let status: 'healthy' | 'warning' | 'critical' = 'healthy';
    if (issues.length > 0) {
      status = issues.some(issue => 
        issue.includes('critical') || 
        performanceMetrics.errorRate > 10 || 
        performanceMetrics.averageResponseTime > 200
      ) ? 'critical' : 'warning';
    }
    
    return {
      status,
      metrics: performanceMetrics,
      issues,
      recommendations
    };
  }

  /**
   * Clear all caches (use with caution)
   */
  static clearCache(): void {
    sessionCache.flushAll();
    authCache.flushAll();
    cacheStats = { hits: 0, misses: 0, sets: 0, deletes: 0 };
    logger.info("Session caches cleared");
  }

  /**
   * Implement dynamic cache expiration based on logout events
   * Requirement 4.2: Dynamic cache expiration based on logout events
   */
  static async invalidateCacheOnLogoutEvent(
    userId: string, 
    sessionId?: string, 
    tokenHash?: string
  ): Promise<void> {
    try {
      logger.info(`Implementing dynamic cache expiration for logout event`, {
        userId,
        sessionId,
        tokenHash: tokenHash ? tokenHash.substring(0, 8) + '...' : undefined
      });

      // Step 1: Immediate cache invalidation (TTL = 0)
      const securityContext = { isLogoutEvent: true };
      
      // Clear specific session caches if token hash is provided
      if (tokenHash) {
        const keys = this.generateCacheKeys(tokenHash, undefined, userId);
        
        logger.info(`[Cache Debug] Clearing cache keys for logout: sessionKey=${keys.sessionKey}, authKey=${keys.authKey}, tokenHash=${tokenHash.substring(0, 8)}...`);
        
        // Check if keys exist before deletion
        const sessionExists = sessionCache.has(keys.sessionKey);
        const authExists = authCache.has(keys.authKey);
        
        logger.info(`[Cache Debug] Cache existence before deletion: sessionExists=${sessionExists}, authExists=${authExists}`);
        
        // If session exists in cache, mark it as inactive before deletion
        if (sessionExists) {
          const cachedSession = sessionCache.get<any>(keys.sessionKey);
          if (cachedSession) {
            cachedSession.is_active = false;
            sessionCache.set(keys.sessionKey, cachedSession, 1); // Set with 1 second TTL to expire quickly
            logger.info(`[Cache Debug] Marked cached session as inactive before deletion`);
          }
        }
        
        // Remove from both caches immediately
        const sessionDeleted = sessionCache.del(keys.sessionKey);
        const authDeleted = authCache.del(keys.authKey);
        
        // Verify deletion worked
        const sessionStillExists = sessionCache.has(keys.sessionKey);
        const authStillExists = authCache.has(keys.authKey);
        
        logger.info(`[Cache Debug] Cache deletion results: sessionDeleted=${sessionDeleted}, authDeleted=${authDeleted}, sessionStillExists=${sessionStillExists}, authStillExists=${authStillExists}`);
        
        // Log immediate invalidation
        addCacheAuditEntry({
          operation: 'invalidate',
          cacheType: 'both',
          key: keys.sessionKey,
          userId,
          sessionId,
          success: true,
          metadata: { 
            reason: 'logout_event', 
            immediate: true,
            ttl: getSecurityOptimizedTTL('critical', securityContext),
            sessionDeleted,
            authDeleted
          }
        });
      } else {
        logger.warn(`[Cache Debug] No token hash provided for logout cache invalidation`, { userId, sessionId });
      }

      // Step 2: Clear all user-related cache entries
      await this.invalidateUserCaches(userId);

      // Step 3: Set cache bypass entries to prevent stale cache hits
      await this.setCacheBypassForLogout(userId, tokenHash);

      // Step 4: Notify frontend for immediate cache clearing
      if (tokenHash) {
        await this.notifyFrontendCacheInvalidation(tokenHash, userId, 'logout');
      }

      logger.info(`Dynamic cache expiration completed for logout event`, { userId });

    } catch (error: any) {
      logger.error(`Error implementing dynamic cache expiration for logout: ${error.message}`, {
        userId,
        sessionId,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Set cache bypass entries to prevent stale cache hits after logout
   */
  static async setCacheBypassForLogout(userId: string, tokenHash?: string): Promise<void> {
    try {
      const bypassTTL = 60; // 60 seconds bypass period
      const bypassExpiration = Date.now() + (bypassTTL * 1000);

      // Set user-level bypass
      const userBypassKey = `bypass:user:${userId}`;
      sessionCache.set(userBypassKey, { 
        bypassed: true, 
        reason: 'logout_event',
        exp: bypassExpiration 
      }, bypassTTL);

      // Set token-level bypass if available
      if (tokenHash) {
        const tokenBypassKey = `bypass:token:${tokenHash}`;
        sessionCache.set(tokenBypassKey, { 
          bypassed: true, 
          reason: 'logout_event',
          exp: bypassExpiration 
        }, bypassTTL);
      }

      logger.debug(`Cache bypass entries set for logout event`, {
        userId,
        tokenHash: tokenHash ? tokenHash.substring(0, 8) + '...' : undefined,
        bypassTTL
      });

    } catch (error: any) {
      logger.error(`Error setting cache bypass for logout: ${error.message}`);
    }
  }

  /**
   * Check if cache should be bypassed due to recent logout
   */
  static shouldBypassCacheForUser(userId: string, tokenHash?: string): boolean {
    try {
      // Check user-level bypass
      const userBypassKey = `bypass:user:${userId}`;
      const userBypass = sessionCache.get(userBypassKey) as any;
      
      if (userBypass && userBypass.exp > Date.now()) {
        return true;
      }

      // Check token-level bypass if available
      if (tokenHash) {
        const tokenBypassKey = `bypass:token:${tokenHash}`;
        const tokenBypass = sessionCache.get(tokenBypassKey) as any;
        
        if (tokenBypass && tokenBypass.exp > Date.now()) {
          return true;
        }
      }

      return false;
    } catch (error: any) {
      logger.error(`Error checking cache bypass: ${error.message}`);
      return false; // Default to not bypassing on error
    }
  }

  /**
   * Optimize cache TTL configuration based on security context
   */
  static optimizeCacheTTLForSecurity(
    operationType: 'auth' | 'session' | 'refresh' | 'health' | 'critical',
    securityContext?: {
      isLogoutEvent?: boolean;
      isSuspiciousActivity?: boolean;
      isAccountSwitch?: boolean;
    }
  ): number {
    return getSecurityOptimizedTTL(operationType, securityContext);
  }

  /**
   * Start automated cache cleanup service
   * Requirement 4.3: Add cache cleanup automation for expired entries
   */
  static startCacheCleanupAutomation(): void {
    try {
      cacheCleanupService.startAutomatedCleanup();
      logger.info("Cache cleanup automation started");
    } catch (error: any) {
      logger.error(`Failed to start cache cleanup automation: ${error.message}`);
    }
  }

  /**
   * Stop automated cache cleanup service
   */
  static stopCacheCleanupAutomation(): void {
    try {
      cacheCleanupService.stopAutomatedCleanup();
      logger.info("Cache cleanup automation stopped");
    } catch (error: any) {
      logger.error(`Failed to stop cache cleanup automation: ${error.message}`);
    }
  }

  /**
   * Get cache cleanup statistics
   */
  static getCacheCleanupStats() {
    return cacheCleanupService.getCleanupStats();
  }

  /**
   * Force cleanup of expired cache entries
   */
  static async forceCleanupExpiredEntries() {
    return await cacheCleanupService.forceCleanupExpired();
  }

  /**
   * Check cache health and get recommendations
   */
  static async checkCacheHealth() {
    return await cacheCleanupService.checkCacheHealth();
  }

  /**
   * Generate standardized cache keys
   */
  static generateCacheKeys(tokenHash?: string, refreshHash?: string, userId?: string): CacheKeyFormat {
    return {
      sessionKey: tokenHash ? `session:token:${tokenHash}` : '',
      authKey: tokenHash ? `auth:${tokenHash}` : '',
      userKey: userId ? `user:${userId}` : '',
      refreshKey: refreshHash ? `session:refresh:${refreshHash}` : ''
    };
  }

  /**
   * Complete login cache invalidation workflow
   * Handles comprehensive cache clearing and session isolation for account switching
   */
  static async executeLoginCacheInvalidationWorkflow(userId: string, sessionInfo?: any): Promise<void> {
    try {
      logger.info(`Starting login cache invalidation workflow for user: ${userId}`);

      // Step 1: Clear all existing user caches
      await this.clearUserCachesForLogin(userId);

      // Step 2: Disconnect any existing sockets for this user to prevent session inheritance
      try {
        await this.disconnectUserSockets(userId, "ACCOUNT_SWITCH");
        logger.debug(`Disconnected existing sockets for user: ${userId}`);
      } catch (socketError: any) {
        logger.warn(`Failed to disconnect sockets during login workflow for user ${userId}: ${socketError.message}`);
      }

      // Step 3: Deactivate all existing sessions for this user
      const deactivatedCount = await Session.update(
        { is_active: false },
        { 
          where: { 
            user_id: userId, 
            is_active: true 
          } 
        }
      );
      logger.debug(`Deactivated ${deactivatedCount[0]} existing sessions for user: ${userId}`);

      // Step 4: Clear any residual cache entries that might contain user data
      await this.clearResidualUserCaches(userId);

      // Step 5: Reset authentication state for complete account switching isolation
      await this.resetAuthenticationState(userId);

      // Step 6: Notify frontend to clear all caches for complete isolation
      if (sessionInfo?.frontendUrl) {
        try {
          await this.notifyFrontendCacheInvalidation("*", userId, "logout");
          logger.debug(`Frontend cache invalidation notified for user: ${userId}`);
        } catch (frontendError: any) {
          logger.warn(`Frontend cache notification failed during login workflow: ${frontendError.message}`);
        }
      }

      logger.info(`Login cache invalidation workflow completed successfully for user: ${userId}`);

    } catch (error: any) {
      logger.error(`Login cache invalidation workflow failed for user ${userId}: ${error.message}`);
      throw error;
    }
  }

  /**
   * Reset authentication state for account switching
   * Ensures complete isolation between different user accounts
   */
  static async resetAuthenticationState(userId: string, newSessionId?: string): Promise<void> {
    try {
      logger.debug(`Starting authentication state reset for user: ${userId}`);

      // Step 1: Clear all authentication-related caches
      await this.clearResidualUserCaches(userId);

      // Step 2: Reset any user-specific authentication flags or states
      // This could include clearing any temporary authentication data
      const userKey = this.generateCacheKeys(undefined, undefined, userId).userKey;
      if (userKey) {
        sessionCache.del(userKey);
        authCache.del(userKey);
      }

      // Step 3: Clear any session-specific authentication state
      if (newSessionId) {
        // Ensure the new session starts with a clean state
        const sessionStateKey = `session:state:${newSessionId}`;
        sessionCache.del(sessionStateKey);
        authCache.del(sessionStateKey);
      }

      // Step 4: Clear any user-specific temporary authentication data
      const tempAuthKeys = [
        `temp:auth:${userId}`,
        `pending:auth:${userId}`,
        `switch:auth:${userId}`
      ];

      tempAuthKeys.forEach(key => {
        sessionCache.del(key);
        authCache.del(key);
      });

      logger.debug(`Authentication state reset completed for user: ${userId}`);

    } catch (error: any) {
      logger.error(`Error resetting authentication state for user ${userId}: ${error.message}`);
      throw error;
    }
  }

  /**
   * Clear residual user caches that might not be caught by standard invalidation
   */
  static async clearResidualUserCaches(userId: string): Promise<void> {
    try {
      let deletedCount = 0;

      // Clear any cache entries with user ID patterns
      const sessionKeys = sessionCache.keys();
      const authKeys = authCache.keys();

      // More comprehensive pattern matching for user-related cache entries
      const userPatterns = [
        userId,
        `user:${userId}`,
        `session:user:${userId}`,
        `auth:user:${userId}`
      ];

      sessionKeys.forEach(key => {
        if (userPatterns.some(pattern => key.includes(pattern))) {
          sessionCache.del(key);
          deletedCount++;
        }
      });

      authKeys.forEach(key => {
        if (userPatterns.some(pattern => key.includes(pattern))) {
          authCache.del(key);
          deletedCount++;
        }
      });

      cacheStats.deletes += deletedCount;

      if (deletedCount > 0) {
        logger.debug(`Cleared ${deletedCount} residual cache entries for user: ${userId}`);
      }

    } catch (error: any) {
      logger.error(`Error clearing residual user caches for user ${userId}: ${error.message}`);
      throw error;
    }
  }

  /**
   * Clear all authentication caches for a user before new login
   * This ensures session isolation between different accounts
   */
  static async clearUserCachesForLogin(userId: string): Promise<void> {
    try {
      logger.debug(`Starting pre-login cache clearing for user: ${userId}`);

      // Get all sessions for the user (both active and inactive) to clear their caches
      const userSessions = await Session.findAll({
        where: { user_id: userId },
        attributes: ['id', 'token_hash', 'refresh_token_hash']
      });

      let deletedCount = 0;

      // Clear cache for each session associated with this user
      for (const session of userSessions) {
        const keys = this.generateCacheKeys(
          session.token_hash || undefined,
          session.refresh_token_hash || undefined,
          userId
        );

        // Clear all cache entries for this session
        if (keys.sessionKey) {
          sessionCache.del(keys.sessionKey);
          deletedCount++;
        }
        if (keys.authKey) {
          authCache.del(keys.authKey);
          deletedCount++;
        }
        if (keys.refreshKey) {
          sessionCache.del(keys.refreshKey);
          deletedCount++;
        }
      }

      // Clear user-specific cache namespace
      const userKey = this.generateCacheKeys(undefined, undefined, userId).userKey;
      if (userKey) {
        sessionCache.del(userKey);
        authCache.del(userKey);
        deletedCount += 2;
      }

      // Clear any cache entries that might contain user ID patterns (comprehensive cleanup)
      const sessionKeys = sessionCache.keys();
      const authKeys = authCache.keys();
      
      sessionKeys.forEach(key => {
        if (key.includes(userId)) {
          sessionCache.del(key);
          deletedCount++;
        }
      });

      authKeys.forEach(key => {
        if (key.includes(userId)) {
          authCache.del(key);
          deletedCount++;
        }
      });

      cacheStats.deletes += deletedCount;

      logger.info(`Pre-login cache clearing completed for user ${userId}: ${deletedCount} entries cleared`);

      // Batch notify frontend cache invalidation for all user sessions
      if (userSessions.length > 0) {
        // Use a single wildcard invalidation instead of individual calls
        await this.notifyFrontendCacheInvalidation("*", userId, 'logout');
        logger.debug(`Batched frontend cache invalidation for ${userSessions.length} user sessions`);
      }

    } catch (error: any) {
      logger.error(`Error clearing user caches for login (user ${userId}): ${error.message}`);
      throw error;
    }
  }

  /**
   * Comprehensive user-based cache invalidation
   * Clears all cache entries associated with a specific user
   */
  static async invalidateUserCaches(userId: string): Promise<void> {
    const startTime = Date.now();
    
    try {
      logger.debug(`Starting comprehensive cache invalidation for user: ${userId}`);

      // Get all active sessions for the user to clear their caches
      const userSessions = await Session.findAll({
        where: {
          user_id: userId,
          is_active: true
        },
        attributes: ['id', 'token_hash', 'refresh_token_hash']
      });

      let deletedCount = 0;
      const clearedKeys: string[] = [];

      // Clear cache for each session
      for (const session of userSessions) {
        const keys = this.generateCacheKeys(
          session.token_hash || undefined,
          session.refresh_token_hash || undefined,
          userId
        );

        // Clear session cache entries
        if (keys.sessionKey) {
          sessionCache.del(keys.sessionKey);
          clearedKeys.push(keys.sessionKey);
          deletedCount++;
        }
        if (keys.authKey) {
          authCache.del(keys.authKey);
          clearedKeys.push(keys.authKey);
          deletedCount++;
        }
        if (keys.refreshKey) {
          sessionCache.del(keys.refreshKey);
          clearedKeys.push(keys.refreshKey);
          deletedCount++;
        }
      }

      // Clear any user-specific cache entries
      const userKey = this.generateCacheKeys(undefined, undefined, userId).userKey;
      if (userKey) {
        sessionCache.del(userKey);
        authCache.del(userKey);
        clearedKeys.push(userKey);
        deletedCount += 2;
      }

      // Clear any cache entries that might use user ID patterns
      const sessionKeys = sessionCache.keys();
      const authKeys = authCache.keys();
      
      // Clear session cache entries containing user ID
      sessionKeys.forEach(key => {
        if (key.includes(userId)) {
          sessionCache.del(key);
          clearedKeys.push(key);
          deletedCount++;
        }
      });

      // Clear auth cache entries containing user ID
      authKeys.forEach(key => {
        if (key.includes(userId)) {
          authCache.del(key);
          clearedKeys.push(key);
          deletedCount++;
        }
      });

      cacheStats.deletes += deletedCount;

      // Log comprehensive cache invalidation audit entry
      addCacheAuditEntry({
        operation: 'invalidate',
        cacheType: 'both',
        userId,
        success: true,
        duration: Date.now() - startTime,
        metadata: {
          deletedCount,
          sessionsProcessed: userSessions.length,
          clearedKeys: clearedKeys.slice(0, 10), // Log first 10 keys to avoid spam
          totalKeys: clearedKeys.length
        }
      });

      trackCachePerformance('invalidate', startTime, true);
      logger.info(`User cache invalidation completed for user ${userId}: ${deletedCount} entries cleared`);

      // Batch notify frontend cache invalidation for all user sessions
      if (userSessions.length > 0) {
        // Use a single wildcard invalidation instead of individual calls
        await this.notifyFrontendCacheInvalidation("*", userId, 'logout');
        logger.debug(`Batched frontend cache invalidation for ${userSessions.length} user sessions during user cache invalidation`);
      }

      // Log cache invalidation event
      const event: CacheInvalidationEvent = {
        type: 'logout',
        userId,
        timestamp: new Date().toISOString()
      };
      logger.info(`Cache invalidation event completed`, {
        event,
        performance: {
          duration: Date.now() - startTime,
          entriesCleared: deletedCount,
          sessionsProcessed: userSessions.length
        }
      });

    } catch (error: any) {
      // Log cache invalidation error
      addCacheAuditEntry({
        operation: 'invalidate',
        cacheType: 'both',
        userId,
        success: false,
        duration: Date.now() - startTime,
        metadata: { error: error.message }
      });
      
      trackCachePerformance('invalidate', startTime, false);
      logger.error(`Error invalidating user caches for user ${userId}: ${error.message}`, {
        duration: Date.now() - startTime
      });
      throw error;
    }
  }

  /**
   * Session-based cache clearing functionality
   * Clears cache entries for a specific session
   */
  static async invalidateSessionCaches(sessionId: string): Promise<void> {
    try {
      logger.debug(`Starting session cache invalidation for session: ${sessionId}`);

      // Get session details
      const session = await Session.findByPk(sessionId, {
        attributes: ['id', 'user_id', 'token_hash', 'refresh_token_hash']
      });

      if (!session) {
        logger.warn(`Session not found for cache invalidation: ${sessionId}`);
        return;
      }

      const keys = this.generateCacheKeys(
        session.token_hash || undefined,
        session.refresh_token_hash || undefined,
        session.user_id
      );

      let deletedCount = 0;

      // Clear all cache entries for this session
      if (keys.sessionKey) {
        sessionCache.del(keys.sessionKey);
        deletedCount++;
      }
      if (keys.authKey) {
        authCache.del(keys.authKey);
        deletedCount++;
      }
      if (keys.refreshKey) {
        sessionCache.del(keys.refreshKey);
        deletedCount++;
      }

      cacheStats.deletes += deletedCount;

      logger.info(`Session cache invalidation completed for session ${sessionId}: ${deletedCount} entries cleared`);

      // Log cache invalidation event
      const event: CacheInvalidationEvent = {
        type: 'session_expired',
        userId: session.user_id,
        sessionId,
        tokenHash: session.token_hash || undefined,
        timestamp: new Date().toISOString()
      };
      logger.debug(`Cache invalidation event: ${JSON.stringify(event)}`);

    } catch (error: any) {
      logger.error(`Error invalidating session caches for session ${sessionId}: ${error.message}`);
      throw error;
    }
  }

  /**
   * Invalidate session cache (legacy method - enhanced)
   */
  static invalidateSessionCache(tokenOrHash?: string, refreshTokenOrHash?: string): void {
    const isHex64 = (s: string): boolean =>
      typeof s === "string" && s.length === 64 && /^[a-f0-9]+$/i.test(s);

    let deletedCount = 0;

    if (tokenOrHash) {
      const tokenHash = isHex64(tokenOrHash) ? tokenOrHash : sha256Hex(tokenOrHash);
      const keys = this.generateCacheKeys(tokenHash);

      sessionCache.del(keys.sessionKey);
      authCache.del(keys.authKey);
      deletedCount += 2;
    }

    if (refreshTokenOrHash) {
      const refreshHash = isHex64(refreshTokenOrHash)
        ? refreshTokenOrHash
        : sha256Hex(refreshTokenOrHash);
      const keys = this.generateCacheKeys(undefined, refreshHash);

      sessionCache.del(keys.refreshKey);
      deletedCount++;
    }

    cacheStats.deletes += deletedCount;
  }

  /**
   * Deactivate session with comprehensive cache cleanup
   */
  static async deactivateSession(sessionId: string): Promise<boolean> {
    try {
      const session = await Session.findByPk(sessionId);
      if (!session) {
        return false;
      }

      // Deactivate session
      await session.update({ is_active: false });

      // Use comprehensive session cache invalidation
      await this.invalidateSessionCaches(sessionId);

      // Proactively disconnect any active sockets for this user
      try {
        await SessionService.disconnectUserSockets(session.user_id, "SESSION_REVOKED");
      } catch (e: any) {
        logger.warn(`Failed to disconnect sockets for user ${session.user_id}: ${e.message}`);
      }

      logger.info(`Session deactivated: ${sessionId}`);
      return true;
    } catch (error: any) {
      logger.error(`Error deactivating session: ${error.message}`);
      throw error;
    }
  }

  /**
   * Disconnect all sockets for a user (e.g., after session revocation/logout)
   */
  static async disconnectUserSockets(
    userId: string,
    reason: string = "SESSION_REVOKED",
  ): Promise<boolean> {
    return disconnectUserSocketsImpl(userId, reason);
  }

  /**
   * Track socket connection for a session
   */
  static async trackSocketConnection(tokenOrHash: string, socketId: string): Promise<boolean> {
    try {
      const isHex64 = (s: string): boolean =>
        typeof s === "string" && s.length === 64 && /^[a-f0-9]+$/i.test(s);

      const tokenHash = isHex64(tokenOrHash) ? tokenOrHash : sha256Hex(tokenOrHash);
      const now = new Date();

      // Update session with socket connection info
      const [updatedCount] = await Session.update(
        {
          last_activity: now,
          ...(Session.rawAttributes.socket_connected && { socket_connected: true }),
          ...(Session.rawAttributes.socket_id && { socket_id: socketId }),
        },
        {
          where: {
            token_hash: tokenHash,
            is_active: true,
          },
        },
      );

      if (updatedCount > 0) {
        // Invalidate cache to ensure fresh data using standardized method
        this.invalidateSessionCache(tokenHash);
        logger.debug(`Socket connection tracked for session with token hash`);
        return true;
      }

      return false;
    } catch (error: any) {
      logger.error(`Error tracking socket connection: ${error.message}`);
      return false;
    }
  }

  /**
   * Track socket disconnection for a session
   */
  static async trackSocketDisconnection(tokenOrHash: string): Promise<boolean> {
    try {
      const isHex64 = (s: string): boolean =>
        typeof s === "string" && s.length === 64 && /^[a-f0-9]+$/i.test(s);

      const tokenHash = isHex64(tokenOrHash) ? tokenOrHash : sha256Hex(tokenOrHash);
      const now = new Date();

      // Update session to mark socket as disconnected
      const [updatedCount] = await Session.update(
        {
          last_activity: now,
          ...(Session.rawAttributes.socket_connected && { socket_connected: false }),
          ...(Session.rawAttributes.socket_id && { socket_id: null }),
        },
        {
          where: {
            token_hash: tokenHash,
            is_active: true,
          },
        },
      );

      if (updatedCount > 0) {
        // Invalidate cache to ensure fresh data using standardized method
        this.invalidateSessionCache(tokenHash);
        logger.debug(`Socket disconnection tracked for session with token hash`);
        return true;
      }

      return false;
    } catch (error: any) {
      logger.error(`Error tracking socket disconnection: ${error.message}`);
      return false;
    }
  }

  /**
   * Get sessions with active socket connections
   */
  static async getActiveSocketSessions(): Promise<any[]> {
    try {
      const whereClause: any = {
        is_active: true,
      };

      // Only add socket conditions if columns exist
      if (Session.rawAttributes.socket_connected) {
        whereClause.socket_connected = true;
      }
      if (Session.rawAttributes.socket_id) {
        whereClause.socket_id = { [Op.ne]: null };
      }

      const sessions = await Session.findAll({
        where: whereClause,
        include: [
          {
            model: User,
            as: "user",
            attributes: ["id", "username", "name", "email", "role"],
          },
        ],
      });

      return sessions;
    } catch (error: any) {
      logger.error(`Error getting active socket sessions: ${error.message}`);
      throw error;
    }
  }

  /**
   * Clean up expired sessions
   */
  static async cleanupExpiredSessions(): Promise<CleanupResult> {
    try {
      const now = new Date();

      // Find potentially expired sessions
      const potentiallyExpiredSessions = await Session.findAll({
        where: {
          [Op.or]: [
            {
              expires_at: {
                [Op.lt]: new Date(
                  now.getTime() -
                    SESSION_CLEANUP_CONFIG.EXPIRED_SESSION_GRACE_PERIOD_MINUTES * 60 * 1000,
                ),
              },
            },
            {
              is_active: true,
              last_activity: {
                [Op.lt]: new Date(
                  now.getTime() -
                    SESSION_CLEANUP_CONFIG.INACTIVE_SESSION_THRESHOLD_HOURS * 60 * 60 * 1000,
                ),
              },
            },
          ],
        },
        attributes: ["id", "user_id", "token_hash", "refresh_token_hash"],
      });

      if (potentiallyExpiredSessions.length === 0) {
        logger.debug("No potentially expired sessions found");
        return { cleaned: 0 };
      }

      // Get SocketCore instance to check active connections
      let socketCore: any = null;
      try {
        const socketCoreMod: any = await import("../socket/core/SocketCore.js");
        socketCore = socketCoreMod?.socketCore || null;
        if (socketCore && socketCore.getIO()) {
          logger.debug("SocketCore loaded successfully for session cleanup");
        } else {
          logger.warn("SocketCore loaded but Socket.IO instance not available");
          socketCore = null;
        }
      } catch (e: any) {
        logger.warn(`SocketCore not available for connection checking: ${e.message}`);
      }

      // Filter out sessions with active socket connections
      const expiredSessions: any[] = [];
      const protectedSessions: any[] = [];

      for (const session of potentiallyExpiredSessions) {
        // Check if user has active socket connections
        const hasActiveConnection = socketCore && socketCore.isUserConnected(session.user_id);

        if (hasActiveConnection) {
          // User has active socket connection, protect this session
          protectedSessions.push(session);
          logger.info(
            `Protecting active session for user ${session.user_id} - socket connection detected`,
          );
        } else {
          // No active connection, mark for cleanup
          expiredSessions.push(session);
          logger.debug(
            `Marking session for cleanup - user ${session.user_id} has no active socket connection`,
          );
        }
      }

      // Update last_activity for protected sessions to prevent future cleanup
      if (protectedSessions.length > 0) {
        const protectedIds = protectedSessions.map((s) => s.id);
        await Session.update(
          { last_activity: now },
          {
            where: {
              id: { [Op.in]: protectedIds },
            },
          },
        );
        logger.info(
          `Protected ${protectedSessions.length} sessions with active socket connections`,
        );
      }

      if (expiredSessions.length === 0) {
        logger.debug("No expired sessions found");
        return { cleaned: 0 };
      }

      // Clean up cache for expired sessions
      expiredSessions.forEach((session) => {
        this.invalidateSessionCache(session.token_hash, session.refresh_token_hash);
      });

      // Deactivate expired sessions
      const cleanedCount = await Session.update(
        { is_active: false },
        {
          where: {
            id: {
              [Op.in]: expiredSessions.map((s) => s.id),
            },
          },
        },
      );

      // Proactively disconnect sockets for users with expired sessions
      try {
        const userIds = Array.from(new Set(expiredSessions.map((s) => s.user_id).filter(Boolean)));
        for (const uid of userIds) {
          await SessionService.disconnectUserSockets(uid, "SESSION_EXPIRED");
        }
      } catch (e: any) {
        logger.warn(`Failed to disconnect sockets for expired sessions: ${e.message}`);
      }

      logger.info(`Cleaned up ${cleanedCount[0]} expired sessions`);
      return { cleaned: cleanedCount[0] };
    } catch (error: any) {
      logger.error(`Error cleaning up expired sessions: ${error.message}`);
      throw error;
    }
  }

  /**
   * Clean up old inactive sessions (hard delete)
   */
  static async cleanupOldSessions(daysOld: number = 30): Promise<DeleteResult> {
    try {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - daysOld);

      const whereClause: any = {
        is_active: false,
      };

      // Use updated_at if available, otherwise use createdAt
      if (Session.rawAttributes.updated_at) {
        whereClause.updated_at = { [Op.lt]: cutoffDate };
      } else if (Session.rawAttributes.updatedAt) {
        whereClause.updatedAt = { [Op.lt]: cutoffDate };
      } else {
        whereClause.created_at = { [Op.lt]: cutoffDate };
      }

      const deletedCount = await Session.destroy({
        where: whereClause,
      });

      logger.info(`Permanently deleted ${deletedCount} old inactive sessions`);
      return { deleted: deletedCount };
    } catch (error: any) {
      logger.error(`Error cleaning up old sessions: ${error.message}`);
      throw error;
    }
  }

  /**
   * Get session statistics
   */
  static async getSessionStats(): Promise<SessionStats> {
    try {
      const now = new Date();

      // Get total count
      const totalCount = await Session.count();

      // Get active count
      const activeCount = await Session.count({
        where: { is_active: true },
      });

      // Get valid (non-expired) count
      const validCount = await Session.count({
        where: {
          expires_at: { [Op.gt]: now },
        },
      });

      return {
        database: {
          total: totalCount.toString(),
          active: activeCount.toString(),
          valid: validCount.toString(),
        },
        cache: {
          keys: sessionCache.keys().length,
          stats: cacheStats,
        },
      };
    } catch (error: any) {
      logger.error(`Error getting session stats: ${error.message}`);
      throw error;
    }
  }

  
}

/**
 * Initialize session cleanup scheduler
 */
export const initSessionCleanup = (): void => {
  // Clean up expired sessions every 30 minutes
  setInterval(
    async () => {
      try {
        await SessionService.cleanupExpiredSessions();
      } catch (error: any) {
        logger.error(`Scheduled session cleanup failed: ${error.message}`);
      }
    },
    30 * 60 * 1000,
  ); // 30 minutes

  // Clean up old sessions daily at 2 AM
  const scheduleOldSessionCleanup = () => {
    const now = new Date();
    const tomorrow2AM = new Date(now);
    tomorrow2AM.setDate(tomorrow2AM.getDate() + 1);
    tomorrow2AM.setHours(2, 0, 0, 0);

    const msUntil2AM = tomorrow2AM.getTime() - now.getTime();

    setTimeout(async () => {
      try {
        await SessionService.cleanupOldSessions();
      } catch (error: any) {
        logger.error(`Scheduled old session cleanup failed: ${error.message}`);
      }

      // Schedule next cleanup in 24 hours
      setInterval(
        async () => {
          try {
            await SessionService.cleanupOldSessions();
          } catch (error: any) {
            logger.error(`Scheduled old session cleanup failed: ${error.message}`);
          }
        },
        24 * 60 * 60 * 1000,
      ); // 24 hours
    }, msUntil2AM);
  };

  scheduleOldSessionCleanup();

  logger.info("Session cleanup scheduler initialized");
};

export default SessionService;
