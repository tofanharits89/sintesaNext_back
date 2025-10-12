/**
 * Simplified Session Management Module
 *
 * This is a refactored version of the complex SessionManager that:
 * - Removes complex bypass flag logic
 * - Eliminates device fingerprinting remnants
 * - Simplifies cache management
 * - Reduces complexity in session validation
 */

import { Session, User } from "../../../../models/index.js";
import { sha256Hex } from "../../../../utils/tokenHash.js";
import { Op } from "sequelize";
import logger from "../../../../config/logger.js";
import { sessionCache } from "./config.js";
import { getSecurityOptimizedTTL } from "../../../../config/cacheConfig.js";

export interface SessionStats {
  database: {
    total: string;
    active: string;
    valid: string;
  };
  cache: {
    keys: number;
  };
}

export interface CleanupResult {
  cleaned: number;
}

export interface DeleteResult {
  deleted: number;
}

/**
 * Simplified Session Manager - focuses on core functionality
 */
export class SimplifiedSessionManager {
  /**
   * Get session by token with simplified caching
   */
  static async getSessionByToken(token: string): Promise<any> {
    const tokenHash = sha256Hex(token);
    const cacheKey = `session:${tokenHash}`;

    try {
      // Try cache first
      let session = await sessionCache.get(cacheKey);

      if (session && session.is_active) {
        // Cache hit - ALWAYS verify in DB to prevent user mixup
        try {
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

          if (!dbSession) {
            // Session no longer exists in DB, remove from cache immediately
            await sessionCache.del(cacheKey);
            logger.warn(
              `[SessionManager] Cache miss: session ${cacheKey.substring(0, 20)}... not found in DB`,
            );
            return null;
          }

          // CRITICAL: Verify cached session matches DB session (prevent user mixup)
          const cachedUserId = (session as any).user?.id || session.user_id;
          const dbUserId = (dbSession as any).user?.id || dbSession.user_id;

          if (cachedUserId !== dbUserId) {
            logger.error(
              `[SessionManager] USER MISMATCH detected! Cache user: ${cachedUserId}, DB user: ${dbUserId}. Clearing cache.`,
            );
            await sessionCache.del(cacheKey);
            return null;
          }

          // Update cache with fresh DB data
          const sessionTTL = getSecurityOptimizedTTL("session");
          const freshSession = {
            ...dbSession.toJSON(),
            created: Date.now(),
          };

          await sessionCache.set(cacheKey, freshSession, sessionTTL);
          return freshSession;
        } catch (error) {
          logger.error("Failed to verify session in DB, clearing cache:", error);
          await sessionCache.del(cacheKey);
        }
      }

      // Cache miss - fetch from database
      session = await Session.findOne({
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
      logger.error(
        `Error getting session by token: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  /**
   * Get session by refresh token
   */
  static async getSessionByRefreshToken(refreshToken: string): Promise<any> {
    const refreshHash = sha256Hex(refreshToken);
    const cacheKey = `refresh:${refreshHash}`;

    try {
      // Try cache first
      let session = await sessionCache.get(cacheKey);

      if (session && session.is_active) {
        return session;
      }

      // Cache miss - fetch from database
      session = await Session.findOne({
        where: {
          refresh_token_hash: refreshHash,
          is_active: true,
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
        // Cache the session with TTL
        const refreshTTL = getSecurityOptimizedTTL("refresh");
        const enhancedSession = {
          ...session.toJSON(),
          created: Date.now(),
        };

        await sessionCache.set(cacheKey, enhancedSession, refreshTTL);
      }

      return session;
    } catch (error) {
      logger.error(
        `Error getting session by refresh token: ${error instanceof Error ? error.message : String(error)}`,
      );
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
        // Invalidate cache to ensure fresh data
        const cacheKey = `session:${tokenHash}`;
        await sessionCache.del(cacheKey);
        return true;
      }

      return false;
    } catch (error) {
      logger.error(
        `Error updating session activity: ${error instanceof Error ? error.message : String(error)}`,
      );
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
      logger.error(
        `Error deactivating session: ${error instanceof Error ? error.message : String(error)}`,
      );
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
      logger.error(
        `Error cleaning up expired sessions: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  /**
   * Get session statistics
   */
  static async getSessionStats(): Promise<SessionStats> {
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
          keys: 0, // Simplified cache doesn't expose keys count
        },
      };
    } catch (error) {
      logger.error(
        `Error getting session stats: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  /**
   * Update session data
   */
  static async updateSession(sessionId: string, updates: any): Promise<any> {
    try {
      const session = await Session.findByPk(sessionId);
      if (!session) {
        throw new Error("Session not found");
      }

      // Update session
      await session.update(updates);

      // Clear from cache
      if (session.token_hash) {
        const cacheKey = `session:${session.token_hash}`;
        await sessionCache.del(cacheKey);
      }

      logger.debug(`Session updated and cache invalidated: ${sessionId}`);
      return session;
    } catch (error) {
      logger.error(
        `Error updating session: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  /**
   * Update session activity by user ID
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
    } catch (error) {
      logger.error(
        `Error updating session activity by user: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  /**
   * Track socket connection by token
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
        },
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
        logger.debug(`Socket connection tracked for session with token hash`);
        return true;
      }

      return false;
    } catch (error) {
      logger.error(
        `Error tracking socket connection: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  /**
   * Track socket connection by user ID
   */
  static async trackSocketConnectionByUser(userId: string, socketId: string): Promise<boolean> {
    try {
      const now = new Date();

      // Update all active sessions for this user
      const [updatedCount] = await Session.update(
        {
          last_activity: now,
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
    } catch (error) {
      logger.error(
        `Error tracking socket connection by user: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  /**
   * Track socket disconnection by token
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
        },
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
        logger.debug(`Socket disconnection tracked for session with token hash`);
        return true;
      }

      return false;
    } catch (error) {
      logger.error(
        `Error tracking socket disconnection: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  /**
   * Track socket disconnection by user ID
   */
  static async trackSocketDisconnectionByUser(userId: string): Promise<boolean> {
    try {
      const now = new Date();

      // Update all active sessions for this user
      const [updatedCount] = await Session.update(
        {
          last_activity: now,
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
    } catch (error) {
      logger.error(
        `Error tracking socket disconnection by user: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  /**
   * Get active socket sessions
   */
  static async getActiveSocketSessions(): Promise<any[]> {
    try {
      const sessions = await Session.findAll({
        where: {
          is_active: true,
        },
        include: [
          {
            model: User,
            as: "user",
            attributes: ["id", "username", "name", "email", "role"],
          },
        ],
      });

      return sessions;
    } catch (error) {
      logger.error(
        `Error getting active socket sessions: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  /**
   * Clean up old sessions
   */
  static async cleanupOldSessions(daysOld: number = 30): Promise<DeleteResult> {
    try {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - daysOld);

      const whereClause: any = {
        is_active: false,
      };

      // Use updated_at if available, otherwise use created_at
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
    } catch (error) {
      logger.error(
        `Error cleaning up old sessions: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }
}
