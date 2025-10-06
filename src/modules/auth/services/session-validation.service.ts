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
   * Check for concurrent sessions (device fingerprint validation removed)
   */
  static async validateConcurrentSessions(
    userId: string,
    currentSessionId: string,
    currentDeviceFingerprint?: string // Parameter kept for backward compatibility
  ): Promise<SessionValidationResult> {
    try {
      // Device fingerprint concurrent session validation removed
      // Allowing multiple sessions from different devices
      
      return { valid: true };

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
    deviceFingerprint?: string // Parameter kept for backward compatibility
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