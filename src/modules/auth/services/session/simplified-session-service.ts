/**
 * Simplified Session Service
 * Clean, focused session operations without device fingerprinting
 */

import { Session, User } from "../../../../models/index.js";
import { sha256Hex } from "../../../../utils/tokenHash.js";
import { Op } from "sequelize";
import logger from "../../../../config/logger.js";
import { sessionCache } from "./config.js";
import { getSecurityOptimizedTTL } from "../../../../config/cacheConfig.js";
import { SimplifiedCacheManager } from "./simplified-cache-manager.js";
import { CacheKeyFormat, CleanupResult } from "./simplified-types.js";
import { TokenBlacklistService } from "../../../../services/tokenBlacklist.service.js";

export class SimplifiedSessionService {
  /**
   * Verify auth token (for backward compatibility)
   */
  static async verifyAuthToken(token: string, options?: any): Promise<{ valid: boolean; error?: string; errorType?: string; payload?: any }> {
    try {
      const tokenHash = sha256Hex(token);

      // Check if token is blacklisted
      const blacklistEntry = await TokenBlacklistService.isBlacklisted(tokenHash);
      if (blacklistEntry) {
        logger.warn(`Token access blocked (blacklisted): User ${blacklistEntry.userId}, Reason: ${blacklistEntry.reason}`);
        return { valid: false, error: "Token has been revoked", errorType: "TOKEN_BLACKLISTED" };
      }

      const session = await SimplifiedSessionService.getSessionByToken(token);

      if (!session || !session.is_active) {
        return { valid: false, error: "Session not found or inactive", errorType: "SESSION_INVALID" };
      }

      // Check if session is expired
      if (new Date() > new Date(session.expires_at)) {
        return { valid: false, error: "Session expired", errorType: "SESSION_EXPIRED" };
      }

      // Extract user payload from session
      const payload = {
        userId: session.user?.id,
        username: session.user?.username,
        name: session.user?.name || session.user?.username,
        role: session.user?.role,
        email: session.user?.email,
        kd_kanwil: session.user?.kd_kanwil,
        nm_kanwil: session.user?.nm_kanwil,
        kd_kppn: session.user?.kd_kppn,
        nm_kppn: session.user?.nm_kppn,
        limit_kode_ba: session.user?.limit_kode_ba,
      };

      return { valid: true, payload };
    } catch (error) {
      return { valid: false, error: "Session validation failed", errorType: "VALIDATION_ERROR" };
    }
  }
  /**
   * Get session by token with atomic cache-database coherence
   * FIX: Database-first validation before returning cached data to prevent stale session access
   */
  static async getSessionByToken(token: string): Promise<any> {
    const tokenHash = sha256Hex(token);
    const cacheKey = `session:${tokenHash}`;

    try {
      // Step 1: Check cache
      const cachedSession = await sessionCache.get(cacheKey);

      if (cachedSession && cachedSession.is_active) {
        // Step 2: CRITICAL FIX - Verify database BEFORE returning cached data
        const dbSession = await Session.findOne({
          where: {
            token_hash: tokenHash,
            is_active: true,
            expires_at: { [Op.gt]: new Date() },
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
                "kd_kanwil",
                "nm_kanwil",
                "kd_kppn",
                "nm_kppn",
                "limit_kode_ba",
              ],
            },
          ],
        });

        // Remove stale cache if DB verification fails
        if (!dbSession) {
          await sessionCache.del(cacheKey);
          return null;
        }

        // Return ONLY verified data (never serve unverified cache)
        const sessionTTL = getSecurityOptimizedTTL("session");
        const verifiedSession = {
          ...dbSession.toJSON(),
          created: Date.now(),
        };

        // Update cache in background with fresh verified data (non-blocking)
        sessionCache.set(cacheKey, verifiedSession, sessionTTL).catch((err) => {
          logger.warn(`Failed to update session cache: ${err.message}`);
        });

        return verifiedSession;
      }

      // Cache miss - fetch from database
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
            attributes: [
              "id",
              "username",
              "name",
              "email",
              "role",
              "status",
              "kd_kanwil",
              "nm_kanwil",
              "kd_kppn",
              "nm_kppn",
              "limit_kode_ba",
            ],
          },
        ],
      });

      if (session) {
        // Cache the session with TTL
        const sessionTTL = getSecurityOptimizedTTL("session");
        const enhancedSession = {
          ...session.toJSON(),
          created: Date.now(),
        };

        sessionCache.set(cacheKey, enhancedSession, sessionTTL);
      }

      return session;
    } catch (error) {
      logger.error(`Error getting session by token: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  /**
   * Update session activity
   */
  static async updateSessionActivity(tokenOrHash: string): Promise<boolean> {
    try {
      const isHex64 = (s: string): boolean =>
        typeof s === "string" && s.length === 64 && /^[a-f0-9]+$/i.test(s);

      const tokenHash = isHex64(tokenOrHash) ? tokenOrHash : sha256Hex(tokenOrHash);

      // Update last_activity in database
      const [updatedCount] = await Session.update(
        { last_activity: new Date() },
        {
          where: {
            token_hash: tokenHash,
            is_active: true,
          },
        },
      );

      if (updatedCount > 0) {
        // Invalidate cache to ensure fresh data
        const cacheKey = `session:${tokenHash}`;
        await sessionCache.del(cacheKey);
        return true;
      }

      return false;
    } catch (error) {
      logger.error(`Error updating session activity: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  /**
   * Deactivate session
   */
  static async deactivateSession(sessionId: string): Promise<boolean> {
    try {
      const session = await Session.findByPk(sessionId);
      if (!session) {
        return false;
      }

      // Deactivate session
      await session.update({ is_active: false });

      // Clear from cache
      if (session.token_hash) {
        const cacheKey = `session:${session.token_hash}`;
        await sessionCache.del(cacheKey);
      }

      logger.info(`Session deactivated: ${sessionId}`);
      return true;
    } catch (error) {
      logger.error(`Error deactivating session: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  /**
   * Clean up expired sessions
   */
  static async cleanupExpiredSessions(): Promise<CleanupResult> {
    try {
      const now = new Date();

      // Find and deactivate expired sessions
      const deactivatedCount = await Session.update(
        { is_active: false },
        {
          where: {
            [Op.or]: [
              {
                expires_at: {
                  [Op.lt]: now,
                },
              },
              {
                is_active: true,
                last_activity: {
                  [Op.lt]: new Date(now.getTime() - 2 * 60 * 60 * 1000), // 2 hours
                },
              },
            ],
          },
        },
      );

      logger.info(`Cleaned up ${deactivatedCount[0]} expired sessions`);
      return { cleaned: deactivatedCount[0] };
    } catch (error) {
      logger.error(`Error cleaning up expired sessions: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  /**
   * Get session statistics
   */
  static async getSessionStats(): Promise<any> {
    try {
      const now = new Date();

      // Get counts from database
      const totalCount = await Session.count();
      const activeCount = await Session.count({ where: { is_active: true } });
      const validCount = await Session.count({
        where: { expires_at: { [Op.gt]: now } },
      });

      return {
        database: {
          total: totalCount.toString(),
          active: activeCount.toString(),
          valid: validCount.toString(),
        },
        cache: {
          keys: SimplifiedCacheManager.getCacheStats().session.keys,
        },
      };
    } catch (error) {
      logger.error(`Error getting session stats: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}