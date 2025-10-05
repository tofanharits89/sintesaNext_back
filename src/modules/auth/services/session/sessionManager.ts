/**
 * Session Management Module
 */

import { Session, User } from '../../../../models/index.js';
import { sha256Hex } from '../../../../utils/tokenHash.js';
import { Op } from "sequelize";
import logger from '../../../../config/logger.js';
import { sessionCache, authCache, SESSION_CLEANUP_CONFIG } from './config.js';
import { CacheManager } from './cacheManager.js';
import { CacheInvalidator } from './cacheInvalidator.js';
import { SocketManager } from './socketManager.js';
import { SessionStats, CleanupResult, DeleteResult } from './types.js';
import { 
  getSecurityOptimizedTTL,
  calculateCacheExpiration,
  isSecurityExpired
} from '../../../../config/cacheConfig.js';

export class SessionManager {
  static async getSessionByToken(token: string, options?: { deviceFingerprint?: string }): Promise<any> {
    const startTime = Date.now();
    const tokenHash = sha256Hex(token);
    const deviceFingerprint = options?.deviceFingerprint;

    const fingerprintedKeys = CacheManager.generateCacheKeys(tokenHash, undefined, undefined, deviceFingerprint);
    const legacyKeys = deviceFingerprint ? CacheManager.generateCacheKeys(tokenHash) : fingerprintedKeys;
    const keys = fingerprintedKeys;
    let session: any = null;
    
    // Bypass check: honor logout bypass flags before consulting cache/DB
    try {
      const tokenBypass = sessionCache.get<any>(`bypass:token:${tokenHash}`);
      if (tokenBypass?.bypassed) {
        logger.info(`[Cache Debug] Session bypass active for token; skipping cache/DB lookup`, {
          tokenHash: tokenHash.substring(0, 8) + '...',
          expires: tokenBypass?.exp,
        });
        CacheManager.addAuditEntry({
          operation: 'invalidate',
          cacheType: 'both',
          key: keys.sessionKey,
          success: true,
          metadata: { reason: 'logout_bypass', bypass: true }
        });
        CacheManager.trackPerformance('get', startTime, true);
        return null;
      }
    } catch (error: any) {
      logger.warn(`[Cache Debug] Token bypass check error: ${error.message}`);
    }

    try {
      // Try cache first with security expiration check
      session = sessionCache.get<any>(keys.sessionKey);

      if (!session && deviceFingerprint && legacyKeys.sessionKey !== keys.sessionKey) {
        const fallbackSession = sessionCache.get<any>(legacyKeys.sessionKey);
        if (fallbackSession?.device_fingerprint === deviceFingerprint) {
          session = fallbackSession;
        } else if (fallbackSession) {
          sessionCache.del(legacyKeys.sessionKey);
        }
      }

      if (session) {
        logger.info(`[SessionManager] ========== CACHED SESSION FOUND ==========`, {
          sessionKey: keys.sessionKey,
          sessionId: session?.id,
          isActive: session?.is_active,
          isActiveType: typeof session?.is_active,
          tokenHash: tokenHash.substring(0, 12) + '...',
          userId: session?.user?.id,
          createdAt: session?.created_at,
          lastActivity: session?.last_activity,
        });
        
        // CRITICAL: ALWAYS verify is_active from database for cached sessions
        // This is the only way to guarantee we don't serve stale cache
        logger.info(`[SessionManager] 🔍 CRITICAL CHECK: Verifying session ${session.id} in database...`, {
          tokenHash: tokenHash.substring(0, 12) + '...',
          sessionId: session.id,
        });
        
        try {
          const dbSession = await Session.findOne({
            where: {
              token_hash: tokenHash,
              id: session.id
            },
            attributes: ['id', 'is_active', 'user_id', 'created_at', 'expires_at']
          });
          
          logger.info(`[SessionManager] 🔍 CRITICAL CHECK Result:`, {
            sessionId: session.id,
            dbExists: !!dbSession,
            dbIsActive: dbSession?.is_active,
            dbIsActiveType: typeof dbSession?.is_active,
            dbUserId: (dbSession as any)?.user_id,
            dbCreatedAt: (dbSession as any)?.created_at,
            dbExpiresAt: (dbSession as any)?.expires_at,
            cachedIsActive: session?.is_active,
            tokenHashMatch: dbSession?.id === session.id,
          });
          
          if (!dbSession) {
            logger.warn(`[SessionManager] ❌ CRITICAL REJECT: Session NOT FOUND in database`, {
              sessionId: session?.id,
              tokenHash: tokenHash.substring(0, 12) + '...',
              reason: 'DB_SESSION_NOT_FOUND',
              willReturnNull: true,
            });
            sessionCache.del(keys.sessionKey);
            authCache.del(keys.authKey);
            session = null;
          } else if (dbSession.is_active !== true) {
            logger.warn(`[SessionManager] ❌ CRITICAL REJECT: Session is INACTIVE in database`, {
              sessionId: session?.id,
              dbIsActive: dbSession?.is_active,
              dbIsActiveType: typeof dbSession?.is_active,
              cachedIsActive: session?.is_active,
              tokenHash: tokenHash.substring(0, 12) + '...',
              reason: 'DB_SESSION_INACTIVE',
              willReturnNull: true,
            });
            sessionCache.del(keys.sessionKey);
            authCache.del(keys.authKey);
            session = null;
          } else {
            logger.info(`[SessionManager] ✅ CRITICAL ACCEPT: Database confirmed session is ACTIVE`, {
              sessionId: session.id,
              userId: dbSession.user_id,
              isActive: dbSession.is_active,
            });
          }
        } catch (error: any) {
          logger.error(`[SessionManager] ❌ CRITICAL ERROR: Database check failed`, {
            error: error.message,
            stack: error.stack,
            sessionId: session?.id,
            tokenHash: tokenHash.substring(0, 12) + '...',
          });
          // On error, invalidate cache and force full DB check
          sessionCache.del(keys.sessionKey);
          session = null;
        }

        // Add concurrency check for token refresh operations
        if (session && session.is_active) {
          const now = Date.now();
          const lastActivity = new Date(session.last_activity || session.created_at).getTime();
          const timeSinceActivity = now - lastActivity;

          // If session was updated very recently (within last 5 seconds),
          // there might be a concurrent refresh operation
          if (timeSinceActivity < 5000) {
            logger.debug(`[Concurrency Check] Session recently updated, possible concurrent operation`, {
              sessionId: session.id,
              timeSinceActivity: `${timeSinceActivity}ms`,
              lastActivity: new Date(lastActivity).toISOString()
            });

            // Add a small delay to allow concurrent operations to complete
            await new Promise(resolve => setTimeout(resolve, 50));

            // Quick re-check of session status
            try {
              const freshSession = await Session.findOne({
                where: {
                  token_hash: tokenHash,
                  id: session.id
                },
                attributes: ['id', 'is_active', 'last_activity']
              });

              if (!freshSession || freshSession.is_active !== true) {
                logger.warn(`[Concurrency Rejection] Session became inactive during concurrency check`, {
                  sessionId: session.id,
                  freshActive: freshSession?.is_active
                });
                sessionCache.del(keys.sessionKey);
                authCache.del(keys.authKey);
                session = null;
              }
            } catch (retryError: any) {
              logger.warn(`[Concurrency Check] Error during re-check: ${retryError.message}`);
              // Continue with the original session if re-check fails
            }
          }
        }
      }
      
      // Continue with cached session validation if no bypass
      if (session) {
        const enforceFp = ((process.env.FPR_ENFORCE || 'true') as string).toLowerCase() !== 'false';
        if (enforceFp && deviceFingerprint && session?.device_fingerprint && session.device_fingerprint !== deviceFingerprint) {
          logger.warn(`[Cache Debug] Cached session fingerprint mismatch detected`, {
            expected: deviceFingerprint,
            found: session.device_fingerprint,
            sessionId: session?.id
          });
          sessionCache.del(keys.sessionKey);
          CacheManager.addAuditEntry({
            operation: 'invalidate',
            cacheType: 'session',
            key: keys.sessionKey,
            userId: session?.user?.id,
            sessionId: session?.id,
            success: true,
            metadata: { reason: 'fingerprint_mismatch' }
          });
          CacheManager.trackPerformance('get', startTime, true);
          return null;
        } else if (!enforceFp && deviceFingerprint && session?.device_fingerprint && session.device_fingerprint !== deviceFingerprint) {
          logger.debug(`[Cache Debug] Fingerprint enforcement disabled; accepting cached session despite mismatch`, {
            sessionId: session?.id
          });
        }
        // Additional security expiration check for session operations
        if (!isSecurityExpired(session, 'session')) {
          // CRITICAL: Check if session is still active (cached value might be stale)
          // If session was deactivated from another device, cached is_active might still be true
          if (session?.is_active !== true) {
            logger.warn(`[Cache Debug] Cached session is not active, invalidating cache`, {
              sessionId: session?.id,
              isActive: session?.is_active,
              tokenHash: tokenHash.substring(0, 8) + '...'
            });
            sessionCache.del(keys.sessionKey);
            CacheManager.addAuditEntry({
              operation: 'invalidate',
              cacheType: 'session',
              key: keys.sessionKey,
              userId: session?.user?.id,
              sessionId: session?.id,
              success: true,
              metadata: { reason: 'cached_session_inactive' }
            });
            CacheManager.trackPerformance('get', startTime, true);
            return null;
          }
          
          // User-level bypass check (logout without tokenHash)
          try {
            const uid = session?.user?.id;
            if (uid) {
              const userBypass = sessionCache.get<any>(`bypass:user:${uid}`);
              if (userBypass?.bypassed) {
                // Evict cached session and treat as invalid
                sessionCache.del(keys.sessionKey);
                CacheManager.addAuditEntry({
                  operation: 'invalidate',
                  cacheType: 'session',
                  key: keys.sessionKey,
                  userId: uid,
                  sessionId: session?.id,
                  success: true,
                  metadata: { reason: 'logout_user_bypass' }
                });
                CacheManager.trackPerformance('get', startTime, true);
                return null;
              }
            }
          } catch {}
          CacheManager.updateStats('hits');
          
          // Log cache hit
          CacheManager.addAuditEntry({
            operation: 'get',
            cacheType: 'session',
            key: keys.sessionKey,
            userId: session?.user?.id,
            sessionId: session?.id,
            success: true,
            duration: Date.now() - startTime,
            metadata: { hit: true, hasUser: !!session?.user, securityChecked: true, isActive: session?.is_active }
          });
          
          CacheManager.trackPerformance('get', startTime, true);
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
        logger.info(`[SessionManager] ========== CACHE MISS - QUERYING DATABASE ==========`, {
          sessionKey: keys.sessionKey,
          tokenHash: tokenHash.substring(0, 12) + '...',
          deviceFingerprint: deviceFingerprint?.substring(0, 12) + '...',
        });
      }

      CacheManager.updateStats('misses');

      // Log cache miss
      CacheManager.addAuditEntry({
        operation: 'get',
        cacheType: 'session',
        key: keys.sessionKey,
        success: true,
        duration: Date.now() - startTime,
        metadata: { hit: false }
      });

      // Fetch from database by token hash if column exists; fallback to raw token
      logger.info(`[SessionManager] 🔍 Executing database query...`, {
        tokenHash: tokenHash.substring(0, 12) + '...',
        conditions: {
          token_hash: tokenHash.substring(0, 12) + '...',
          is_active: true,
          expires_at_gt: new Date().toISOString(),
        }
      });
      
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
      
      logger.info(`[SessionManager] 🔍 Database query completed:`, {
        found: !!session,
        sessionId: session?.id,
        isActive: session?.is_active,
        isActiveType: typeof session?.is_active,
        userId: session?.user_id,
        username: session?.user?.username,
        tokenHash: tokenHash.substring(0, 12) + '...',
        createdAt: session?.created_at,
        expiresAt: session?.expires_at,
        lastActivity: session?.last_activity,
      });
      
      if (!session) {
        logger.warn(`[SessionManager] ❌ DATABASE LOOKUP FAILED: No active session found`, {
          tokenHash: tokenHash.substring(0, 12) + '...',
          reason: 'NO_ACTIVE_SESSION_IN_DB',
        });
      }

      if (session) {
        if (deviceFingerprint && session.device_fingerprint && session.device_fingerprint !== deviceFingerprint) {
          const enforceFp = ((process.env.FPR_ENFORCE || 'true') as string).toLowerCase() !== 'false';
          if (enforceFp) {
            logger.warn(`[Cache Debug] Database session fingerprint mismatch`, {
              expected: deviceFingerprint,
              found: session.device_fingerprint,
              sessionId: session.id
            });
            return null;
          } else {
            logger.debug(`[Cache Debug] Fingerprint enforcement disabled; accepting DB session despite mismatch`, {
              sessionId: session.id
            });
          }
        }
        // User-level bypass check after DB fetch
        try {
          const uid = (session as any)?.user?.id;
          if (uid) {
            const userBypass = sessionCache.get<any>(`bypass:user:${uid}`);
            if (userBypass?.bypassed) {
              CacheManager.addAuditEntry({
                operation: 'invalidate',
                cacheType: 'session',
                key: keys.sessionKey,
                userId: uid,
                sessionId: (session as any)?.id,
                success: true,
                metadata: { reason: 'logout_user_bypass_db' }
              });
              CacheManager.trackPerformance('set', startTime, true);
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

        const sessionFingerprint = session.device_fingerprint || deviceFingerprint;
        const storageKeys = CacheManager.generateCacheKeys(
          tokenHash,
          undefined,
          (session as any)?.user_id,
          sessionFingerprint
        );

        sessionCache.set(storageKeys.sessionKey, enhancedSession, sessionTTL);

        if (deviceFingerprint && legacyKeys.sessionKey && legacyKeys.sessionKey !== storageKeys.sessionKey) {
          sessionCache.del(legacyKeys.sessionKey);
        }
        CacheManager.updateStats('sets');
        
        // Log cache set operation
        CacheManager.addAuditEntry({
          operation: 'set',
          cacheType: 'session',
          key: storageKeys.sessionKey,
          userId: session?.user?.id,
          sessionId: session?.id,
          success: true,
          duration: Date.now() - startTime,
          metadata: { ttl: sessionTTL, fromDatabase: true, securityOptimized: true }
        });
        
        CacheManager.trackPerformance('set', startTime, true);
        logger.info(`[Cache Debug] Session re-cached from database: sessionId=${session?.id}, isActive=${session?.is_active}, TTL=${sessionTTL}s`);
      } else {
        logger.info(`[Cache Debug] No session found in database for token ${tokenHash.substring(0, 8)}...`);
      }

      return session;
    } catch (error: any) {
      // Log cache operation error
      CacheManager.addAuditEntry({
        operation: 'get',
        cacheType: 'session',
        key: keys.sessionKey,
        success: false,
        duration: Date.now() - startTime,
        metadata: { error: error.message }
      });
      
      CacheManager.trackPerformance('get', startTime, false);
      logger.error(`Error getting session by token: ${error.message}`, {
        tokenHash: tokenHash.substring(0, 8) + '...',
        duration: Date.now() - startTime
      });
      throw error;
    }
  }

  static async getSessionByRefreshToken(refreshToken: string, options?: { deviceFingerprint?: string }): Promise<any> {
    try {
      const refreshHash = sha256Hex(refreshToken);
      const refreshFingerprint = options?.deviceFingerprint;
      const keys = CacheManager.generateCacheKeys(undefined, refreshHash, undefined, refreshFingerprint);

      // Try cache first with logout bypass and fingerprint checks
      let session = sessionCache.get<any>(keys.refreshKey);
      if (session) {
        logger.info(`[REFRESH CACHE] Session found in cache for refresh token`);
        
        // CRITICAL: ALWAYS verify is_active from database for cached refresh sessions
        // This prevents refresh from working on sessions invalidated by another device
        try {
          const dbSession = await Session.findOne({
            where: {
              refresh_token_hash: refreshHash,
              id: session.id
            },
            attributes: ['id', 'is_active']
          });
          
          logger.info(`[REFRESH CRITICAL CHECK] DB result for session ${session.id}: exists=${!!dbSession}, is_active=${dbSession?.is_active}`);
          
          if (!dbSession || dbSession.is_active !== true) {
            logger.warn(`[REFRESH CRITICAL REJECT] Cached refresh session is inactive in database`, {
              sessionId: session?.id,
              dbActive: dbSession?.is_active,
              cachedActive: session?.is_active
            });
            // Delete stale cache and return null
            sessionCache.del(keys.refreshKey);
            return null;
          } else {
            logger.info(`[REFRESH CRITICAL ACCEPT] Database confirmed refresh session ${session.id} is active`);
          }
        } catch (error: any) {
          logger.error(`[REFRESH CRITICAL ERROR] Error checking refresh session: ${error.message}`);
          sessionCache.del(keys.refreshKey);
          return null;
        }
        
        try {
          const uid = (session as any)?.user?.id;
          if (uid) {
            const userBypass = sessionCache.get<any>(`bypass:user:${uid}`);
            if (userBypass?.bypassed) {
              sessionCache.del(keys.refreshKey);
              CacheManager.addAuditEntry({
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

        // If cache entry has device_fingerprint, ensure it matches current device
        if (refreshFingerprint && session?.device_fingerprint && session.device_fingerprint !== refreshFingerprint) {
          sessionCache.del(keys.refreshKey);
          CacheManager.addAuditEntry({
            operation: 'invalidate',
            cacheType: 'session',
            key: keys.refreshKey,
            userId: (session as any)?.user?.id,
            success: true,
            metadata: { reason: 'refresh_fingerprint_mismatch' }
          });
          return null;
        }

        CacheManager.updateStats('hits');
        logger.debug(`Session cache hit for refresh token`);
        return session;
      }

      CacheManager.updateStats('misses');

      // Fetch from database
      session = await Session.findOne({
        where: {
          [Op.and]: [
            { refresh_token_hash: refreshHash },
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
        // Do not proceed if logout bypass active
        try {
          const uid = (session as any)?.user?.id;
          if (uid) {
            const userBypass = sessionCache.get<any>(`bypass:user:${uid}`);
            if (userBypass?.bypassed) {
              CacheManager.addAuditEntry({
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

        // Enforce device fingerprint if present on session
        if (refreshFingerprint && (session as any).device_fingerprint && (session as any).device_fingerprint !== refreshFingerprint) {
          logger.warn(`[Cache Debug] Refresh session fingerprint mismatch`, {
            expected: refreshFingerprint,
            found: (session as any).device_fingerprint,
            sessionId: (session as any).id
          });
          return null;
        }

        // Adaptive TTL based on security context
        const ttl = getSecurityOptimizedTTL('refresh');
        const enhanced = {
          ...((session as any).toJSON ? (session as any).toJSON() : session),
          created: Date.now(),
          exp: calculateCacheExpiration('refresh')
        };

        sessionCache.set(keys.refreshKey, enhanced, ttl);
        CacheManager.updateStats('sets');
        CacheManager.addAuditEntry({
          operation: 'set',
          cacheType: 'session',
          key: keys.refreshKey,
          userId: (session as any)?.user?.id,
          sessionId: (session as any)?.id,
          success: true,
          metadata: { ttl, fromDatabase: true, securityOptimized: true }
        });
      }

      return session;
    } catch (error: any) {
      logger.error(`Error getting session by refresh token: ${error.message}`);
      throw error;
    }
  }

  static async updateSession(sessionId: string, updates: any): Promise<any> {
    try {
      const session = await Session.findByPk(sessionId);
      if (!session) {
        throw new Error("Session not found");
      }

      // Update session
      await session.update(updates);

      // Use comprehensive session cache invalidation
      await CacheInvalidator.invalidateSessionCaches(sessionId);

      logger.debug(`Session updated and cache invalidated: ${sessionId}`);
      return session;
    } catch (error: any) {
      logger.error(`Error updating session: ${error.message}`);
      throw error;
    }
  }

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
        CacheInvalidator.invalidateSessionCache(tokenHash);
        logger.debug(`Session activity updated for token hash`);
        return true;
      }

      return false;
    } catch (error: any) {
      logger.error(`Error updating session activity: ${error.message}`);
      return false;
    }
  }

  static async deactivateSession(sessionId: string): Promise<boolean> {
    try {
      const session = await Session.findByPk(sessionId);
      if (!session) {
        return false;
      }

      // Deactivate session
      await session.update({ is_active: false });

      // Use comprehensive session cache invalidation
      await CacheInvalidator.invalidateSessionCaches(sessionId);

      // CRITICAL: Set bypass flag to prevent stale cache from being served
      // This ensures immediate invalidation even if cache deletion doesn't propagate instantly
      if (session.token_hash) {
        await CacheInvalidator.setCacheBypassForLogout(session.user_id, session.token_hash);
        logger.debug(`Set bypass flag for deactivated session: ${sessionId}`);
      }

      // Proactively disconnect any active sockets for this user
      try {
        await SocketManager.disconnectUserSockets(session.user_id, "SESSION_REVOKED");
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
        CacheInvalidator.invalidateSessionCache(tokenHash);
        logger.debug(`Socket connection tracked for session with token hash`);
        return true;
      }

      return false;
    } catch (error: any) {
      logger.error(`Error tracking socket connection: ${error.message}`);
      return false;
    }
  }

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
        CacheInvalidator.invalidateSessionCache(tokenHash);
        logger.debug(`Socket disconnection tracked for session with token hash`);
        return true;
      }

      return false;
    } catch (error: any) {
      logger.error(`Error tracking socket disconnection: ${error.message}`);
      return false;
    }
  }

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
        const socketCoreMod: any = await import("../../../../socket/core/SocketCore.js");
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
        CacheInvalidator.invalidateSessionCache(session.token_hash, session.refresh_token_hash);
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
          await SocketManager.disconnectUserSockets(uid, "SESSION_EXPIRED");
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
          stats: CacheManager.getCacheStats().stats,
        },
      };
    } catch (error: any) {
      logger.error(`Error getting session stats: ${error.message}`);
      throw error;
    }
  }

  /**
   * Update session activity by user ID (simplified method for socket auth)
   * This is used when we don't have direct access to the token
   */
  static async updateSessionActivityByUser(userId: string): Promise<boolean> {
    try {
      const now = new Date();

      // Update all active sessions for this user
      const [updatedCount] = await Session.update(
        { last_activity: now },
        {
          where: {
            user_id: userId,
            is_active: true,
          },
        },
      );

      if (updatedCount > 0) {
        logger.debug(`Session activity updated for user ${userId}`);
        return true;
      }

      return false;
    } catch (error: any) {
      logger.error(`Error updating session activity by user: ${error.message}`);
      return false;
    }
  }

  /**
   * Track socket connection by user ID (simplified method for socket auth)
   * This is used when we don't have direct access to the token
   */
  static async trackSocketConnectionByUser(userId: string, socketId: string): Promise<boolean> {
    try {
      const now = new Date();

      // Update all active sessions for this user
      const [updatedCount] = await Session.update(
        {
          last_activity: now,
          ...(Session.rawAttributes.socket_connected && { socket_connected: true }),
          ...(Session.rawAttributes.socket_id && { socket_id: socketId }),
        },
        {
          where: {
            user_id: userId,
            is_active: true,
          },
        },
      );

      if (updatedCount > 0) {
        logger.debug(`Socket connection tracked for user ${userId} with socket ${socketId}`);
        return true;
      }

      return false;
    } catch (error: any) {
      logger.error(`Error tracking socket connection by user: ${error.message}`);
      return false;
    }
  }

  /**
   * Track socket disconnection by user ID (simplified method for socket auth)
   * This is used when we don't have direct access to the token
   */
  static async trackSocketDisconnectionByUser(userId: string): Promise<boolean> {
    try {
      const now = new Date();

      // Update all active sessions for this user
      const [updatedCount] = await Session.update(
        {
          last_activity: now,
          ...(Session.rawAttributes.socket_connected && { socket_connected: false }),
          ...(Session.rawAttributes.socket_id && { socket_id: null }),
        },
        {
          where: {
            user_id: userId,
            is_active: true,
          },
        },
      );

      if (updatedCount > 0) {
        logger.debug(`Socket disconnection tracked for user ${userId}`);
        return true;
      }

      return false;
    } catch (error: any) {
      logger.error(`Error tracking socket disconnection by user: ${error.message}`);
      return false;
    }
  }
}