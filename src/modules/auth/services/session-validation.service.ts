/**
 * Session Validation Service
 * 
 * Provides additional security checks to prevent multi-login scenarios
 * and detect suspicious session activity.
 */

import { Session } from '../../../models/index.js';
import { Op } from "sequelize";
import logger from '../../../config/logger.js';
import { SessionService } from './session.service.js';

export interface SessionValidationResult {
  valid: boolean;
  reason?: string;
  action?: 'deactivate' | 'warn' | 'allow';
  suspiciousActivity?: boolean;
}

export class SessionValidationService {
  /**
   * Check for concurrent sessions from different devices
   */
  static async validateConcurrentSessions(
    userId: string,
    currentSessionId: string,
    currentDeviceFingerprint: string
  ): Promise<SessionValidationResult> {
    try {
      // Find all active sessions for this user
      const activeSessions = await Session.findAll({
        where: {
          user_id: userId,
          is_active: true,
          expires_at: { [Op.gt]: new Date() }
        },
        attributes: ['id', 'device_fingerprint', 'ip_address', 'user_agent', 'created_at']
      });

      // Filter out current session
      const otherSessions = activeSessions.filter(s => s.id !== currentSessionId);

      if (otherSessions.length === 0) {
        return { valid: true };
      }

      // Check for sessions with different device fingerprints
      const differentDeviceSessions = otherSessions.filter(
        s => s.device_fingerprint && s.device_fingerprint !== currentDeviceFingerprint
      );

      if (differentDeviceSessions.length > 0) {
        logger.warn("Multiple active sessions detected from different devices", {
          userId,
          currentSessionId,
          otherSessionsCount: differentDeviceSessions.length,
          deviceFingerprints: differentDeviceSessions.map(s => s.device_fingerprint?.slice(0, 8))
        });

        // Get session details before deactivation for proper cache invalidation
        const sessionsToDeactivate = await Session.findAll({
          where: {
            id: { [Op.in]: differentDeviceSessions.map(s => s.id) }
          },
          attributes: ['id', 'token_hash', 'refresh_token_hash', 'user_id']
        });

        // Deactivate other sessions (single-session enforcement)
        await Session.update(
          { is_active: false },
          {
            where: {
              id: { [Op.in]: differentDeviceSessions.map(s => s.id) }
            }
          }
        );

        // Immediately invalidate auth cache for deactivated sessions
        const { sessionCache, authCache } = await import("../../../services/redisCache.js");
        for (const session of sessionsToDeactivate) {
          try {
            if (session.token_hash) {
              const keys = SessionService.generateCacheKeys(
                session.token_hash,
                session.refresh_token_hash ?? undefined,
                session.user_id
              );
              authCache.del(keys.authKey);
              sessionCache.del(keys.sessionKey);
              if (keys.refreshKey) sessionCache.del(keys.refreshKey);
              logger.debug(`Immediately invalidated auth cache for concurrent session: ${session.id}`);
            }
            await SessionService.invalidateSessionCaches(session.id);
          } catch (error: any) {
            logger.warn(`Failed to invalidate cache for session ${session.id}: ${error.message}`);
          }
        }

        return {
          valid: true,
          action: 'deactivate',
          reason: 'concurrent_sessions_different_devices',
          suspiciousActivity: true
        };
      }

      return { valid: true };
    } catch (error: any) {
      logger.error(`Session validation failed: ${error.message}`, { userId, currentSessionId });
      return { valid: false, reason: 'validation_error' };
    }
  }

  /**
   * Check for rapid session creation (potential brute force)
   */
  static async checkRapidSessionCreation(
    userId: string,
    timeWindowMinutes: number = 5,
    maxSessions: number = 3
  ): Promise<SessionValidationResult> {
    try {
      const timeThreshold = new Date(Date.now() - timeWindowMinutes * 60 * 1000);

      // Use type assertion for timestamp field (Sequelize adds it automatically)
      const recentSessionsCount = await Session.count({
        where: {
          user_id: userId,
          ...(Session.rawAttributes.createdAt ? { createdAt: { [Op.gte]: timeThreshold } } : {}),
        } as any
      }) as number;

      if (recentSessionsCount > maxSessions) {
        logger.warn("Rapid session creation detected", {
          userId,
          recentSessions: recentSessionsCount,
          timeWindowMinutes,
          maxSessions
        });

        return {
          valid: false,
          reason: 'rapid_session_creation',
          action: 'warn',
          suspiciousActivity: true
        };
      }

      return { valid: true };
    } catch (error: any) {
      logger.error(`Rapid session check failed: ${error.message}`, { userId });
      return { valid: true }; // Allow on error to avoid blocking legitimate users
    }
  }

  /**
   * Comprehensive session security validation
   */
  static async validateSessionSecurity(
    userId: string,
    sessionId: string,
    deviceFingerprint: string
  ): Promise<SessionValidationResult> {
    // Check concurrent sessions
    const concurrentCheck = await this.validateConcurrentSessions(
      userId,
      sessionId,
      deviceFingerprint
    );

    if (!concurrentCheck.valid) {
      return concurrentCheck;
    }

    // Check rapid session creation
    const rapidCreationCheck = await this.checkRapidSessionCreation(userId);

    if (!rapidCreationCheck.valid) {
      return rapidCreationCheck;
    }

    // Combine results
    return {
      valid: true,
      suspiciousActivity: concurrentCheck.suspiciousActivity || rapidCreationCheck.suspiciousActivity
    };
  }

  /**
   * Clean up expired sessions for a user
   */
  static async cleanupExpiredUserSessions(userId: string): Promise<number> {
    try {
      const result = await Session.update(
        { is_active: false },
        {
          where: {
            user_id: userId,
            [Op.or]: [
              { expires_at: { [Op.lt]: new Date() } },
              { is_active: false }
            ]
          }
        }
      );

      const cleanedCount = Array.isArray(result) ? result[0] : result;
      
      if (cleanedCount > 0) {
        logger.info(`Cleaned up ${cleanedCount} expired sessions for user ${userId}`);
      }

      return cleanedCount;
    } catch (error: any) {
      logger.error(`Failed to cleanup expired sessions for user ${userId}: ${error.message}`);
      return 0;
    }
  }
}