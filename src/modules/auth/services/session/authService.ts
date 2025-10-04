/**
 * Authentication Service Module
 */

import { Session, User } from '../../../../models/index.js';
import { sha256Hex } from '../../../../utils/tokenHash.js';
import { Op } from "sequelize";
import logger from '../../../../config/logger.js';
import { sessionCache, authCache } from './config.js';
import { CacheManager } from './cacheManager.js';
import { 
  getSecurityOptimizedTTL,
  calculateCacheExpiration,
  isSecurityExpired
} from '../../../../config/cacheConfig.js';

export class AuthService {
  static async verifyAuthToken(
    token: string,
    options?: { deviceFingerprint?: string }
  ): Promise<{ valid: boolean; userId?: string; role?: string }> {
    const startTime = Date.now();
    const tokenHash = sha256Hex(token);
    const deviceFingerprint = options?.deviceFingerprint;
    const fingerprintedKeys = CacheManager.generateCacheKeys(tokenHash, undefined, undefined, deviceFingerprint);
    const legacyKeys = deviceFingerprint ? CacheManager.generateCacheKeys(tokenHash) : fingerprintedKeys;
    const keys = fingerprintedKeys;
    
    // Bypass check: if a logout event recently set a bypass for this token, short-circuit
    try {
      const tokenBypass = sessionCache.get<any>(`bypass:token:${tokenHash}`);
      if (tokenBypass?.bypassed) {
        logger.debug("[Auth Bypass] Token bypass active for auth verification", {
          tokenHash: tokenHash.substring(0, 8) + '...',
          reason: tokenBypass?.reason,
        });
        CacheManager.trackPerformance('get', startTime, true);
        return { valid: false };
      }
    } catch (error) {
      logger.debug("[Auth Bypass] Token bypass check error", {
        error: (error as Error)?.message,
      });
    }
    
    try {
      // Check short-lived auth cache first with security expiration check
      let authResult = authCache.get<any>(keys.authKey);

      if (!authResult && deviceFingerprint && legacyKeys.authKey !== keys.authKey) {
        const fallbackAuth = authCache.get<any>(legacyKeys.authKey);
        if (fallbackAuth?.deviceFingerprint === deviceFingerprint) {
          authResult = fallbackAuth;
        } else if (fallbackAuth) {
          authCache.del(legacyKeys.authKey);
        }
      }
      if (authResult) {
        // Additional security expiration check for auth operations
        if (!isSecurityExpired(authResult, 'auth')) {
          // CRITICAL: Verify session is still active in database
          // Don't trust cached valid status - always check DB
          if (authResult.valid) {
            try {
              const dbSession = await Session.findOne({
                where: {
                  token_hash: tokenHash,
                  expires_at: { [Op.gt]: new Date() }
                },
                attributes: ['id', 'is_active']
              });
              
              if (!dbSession || dbSession.is_active !== true) {
                logger.debug(`[Auth Cache] Cached auth is invalid - session not active in DB`, {
                  tokenHash: tokenHash.substring(0, 8) + '...',
                  dbActive: dbSession?.is_active
                });
                authCache.del(keys.authKey);
                sessionCache.del(keys.sessionKey);
                CacheManager.trackPerformance('get', startTime, true);
                return { valid: false };
              }
            } catch (error: any) {
              logger.warn(`[Auth Cache] Error checking DB for auth: ${error.message}`);
              // On error, invalidate cache and return false
              authCache.del(keys.authKey);
              return { valid: false };
            }
          }
          
          // User-level bypass check (e.g., logout without tokenHash)
          try {
            if (authResult.userId) {
              const userBypass = sessionCache.get<any>(`bypass:user:${authResult.userId}`);
              if (userBypass?.bypassed) {
                // Evict cached auth and treat as invalid
                authCache.del(keys.authKey);
                CacheManager.addAuditEntry({
                  operation: 'invalidate',
                  cacheType: 'auth',
                  key: keys.authKey,
                  userId: authResult.userId,
                  success: true,
                  metadata: { reason: 'logout_user_bypass' }
                });
                CacheManager.trackPerformance('get', startTime, true);
                return { valid: false };
              }
            }
          } catch {}

          // CRITICAL: Validate device fingerprint from cache to prevent cross-device auth
          if (deviceFingerprint && authResult.deviceFingerprint && authResult.deviceFingerprint !== deviceFingerprint) {
            authCache.del(keys.authKey);
            CacheManager.addAuditEntry({
              operation: 'invalidate',
              cacheType: 'auth',
              key: keys.authKey,
              userId: authResult.userId,
              success: true,
              metadata: { reason: 'fingerprint_mismatch' }
            });
            CacheManager.trackPerformance('get', startTime, true);
            return { valid: false };
          }
          
          CacheManager.updateStats('hits');
          
          // Log cache hit
          CacheManager.addAuditEntry({
            operation: 'get',
            cacheType: 'auth',
            key: keys.authKey,
            userId: authResult.userId,
            success: true,
            duration: Date.now() - startTime,
            metadata: { hit: true, valid: authResult.valid, securityChecked: true }
          });
          
          CacheManager.trackPerformance('get', startTime, true);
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

      CacheManager.updateStats('misses');

      // Log cache miss
      CacheManager.addAuditEntry({
        operation: 'get',
        cacheType: 'auth',
        key: keys.authKey,
        success: true,
        duration: Date.now() - startTime,
        metadata: { hit: false }
      });

      // CRITICAL: Always check database for session validity to prevent deactivated sessions from being cached
      const session = await Session.findOne({
        where: {
          token_hash: tokenHash,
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
        valid: !!(s && s.is_active && s.user && s.user.status === "active"),
        userId: s?.user?.id,
        role: s?.user?.role,
      };

      // User-level bypass check post-DB fetch
      try {
        if (result.userId) {
          const userBypass = sessionCache.get<any>(`bypass:user:${result.userId}`);
          if (userBypass?.bypassed) {
            CacheManager.addAuditEntry({
              operation: 'invalidate',
              cacheType: 'auth',
              key: keys.authKey,
              userId: result.userId,
              success: true,
              metadata: { reason: 'logout_user_bypass_db' }
            });
            CacheManager.trackPerformance('get', startTime, true);
            return { valid: false };
          }
        }
      } catch {}

      // Don't cache invalid sessions, and use very short TTL for valid ones
      const authTTL = result.valid ? 60 : 10; // 1 minute for valid, 10 seconds for invalid
      const storedFingerprint = s?.device_fingerprint || deviceFingerprint;
      const enhancedResult = {
        ...result,
        created: Date.now(),
        exp: calculateCacheExpiration('auth'),
        deviceFingerprint: storedFingerprint
      };

      const storageKeys = CacheManager.generateCacheKeys(
        tokenHash,
        undefined,
        result.userId,
        storedFingerprint
      );

      authCache.set(storageKeys.authKey, enhancedResult, authTTL);

      if (deviceFingerprint && legacyKeys.authKey !== storageKeys.authKey) {
        authCache.del(legacyKeys.authKey);
      }
      CacheManager.updateStats('sets');

      // Log cache set operation
      CacheManager.addAuditEntry({
        operation: 'set',
        cacheType: 'auth',
        key: storageKeys.authKey,
        userId: result.userId,
        success: true,
        duration: Date.now() - startTime,
        metadata: { ttl: authTTL, valid: result.valid, securityOptimized: true }
      });

      CacheManager.trackPerformance('set', startTime, true);
      return result;
    } catch (error: any) {
      // Log cache operation error
      CacheManager.addAuditEntry({
        operation: 'get',
        cacheType: 'auth',
        key: keys.authKey,
        success: false,
        duration: Date.now() - startTime,
        metadata: { error: error.message }
      });
      
      CacheManager.trackPerformance('get', startTime, false);
      logger.error(`Error verifying auth token: ${error.message}`, {
        tokenHash: tokenHash.substring(0, 8) + '...',
        duration: Date.now() - startTime
      });
      return { valid: false };
    }
  }
}