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
import { getSocketInstance } from "../socket/socketHandlers.js";

// Session cache with 15-minute TTL
const sessionCache = new NodeCache({
  stdTTL: 900, // 15 minutes
  checkperiod: 120, // Check for expired keys every 2 minutes
  useClones: false, // Better performance for objects
});

// Cache statistics
let cacheStats = {
  hits: 0,
  misses: 0,
  sets: 0,
  deletes: 0,
};

// Helper: disconnect all sockets for a user
async function disconnectUserSocketsImpl(userId, reason = "SESSION_REVOKED") {
  try {
    const io = getSocketInstance?.();
    if (!io) {
      logger.warn("Socket.IO not initialized; cannot disconnect user sockets");
      return false;
    }

    const allSockets = Array.from(io.sockets.sockets.values());
    const userSockets = allSockets.filter((s) => s?.user?.id === userId);

    if (userSockets.length === 0) {
      logger.debug(`No active sockets to disconnect for user ${userId}`);
      return true;
    }

    for (const socket of userSockets) {
      try {
        socket.emit("error", {
          success: false,
          error: { code: reason, message: "Session revoked" },
        });
        socket.disconnect(true);
      } catch (e) {
        logger.warn(
          `Failed to disconnect socket ${socket.id} for user ${userId}: ${e.message}`
        );
      }
    }

    logger.info(
      `Disconnected ${userSockets.length} socket(s) for user ${userId} due to ${reason}`
    );
    return true;
  } catch (error) {
    logger.error(
      `disconnectUserSockets error for user ${userId}: ${error.message}`
    );
    return false;
  }
}

/**
 * Session Service Class
 */
export class SessionService {
  /**
   * Get session by token with caching
   */
  static async getSessionByToken(token) {
    try {
      const tokenHash = sha256Hex(token);
      const cacheKey = `session:token:${tokenHash}`;

      // Try cache first
      let session = sessionCache.get(cacheKey);
      if (session) {
        cacheStats.hits++;
        logger.debug(`Session cache hit for token hash lookup`);
        return session;
      }

      cacheStats.misses++;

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

      if (session) {
        // Cache the session
        sessionCache.set(cacheKey, session, 900); // 15 minutes
        cacheStats.sets++;
        logger.debug(`Session cached for token hash lookup`);
      }

      return session;
    } catch (error) {
      logger.error(`Error getting session by token: ${error.message}`);
      throw error;
    }
  }

  /**
   * Get session by refresh token with caching
   */
  static async getSessionByRefreshToken(refreshToken) {
    try {
      const refreshHash = sha256Hex(refreshToken);
      const cacheKey = `session:refresh:${refreshHash}`;

      // Try cache first
      let session = sessionCache.get(cacheKey);
      if (session) {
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
        // Cache the session
        sessionCache.set(cacheKey, session, 900); // 15 minutes
        cacheStats.sets++;
        logger.debug(`Session cached for refresh token`);
      }

      return session;
    } catch (error) {
      logger.error(`Error getting session by refresh token: ${error.message}`);
      throw error;
    }
  }

  /**
   * Update session with cache invalidation
   */
  static async updateSession(sessionId, updates) {
    try {
      const session = await Session.findByPk(sessionId);
      if (!session) {
        throw new Error("Session not found");
      }

      // Update session
      await session.update(updates);

      // Invalidate cache entries
      this.invalidateSessionCache(
        session.token_hash,
        session.refresh_token_hash
      );

      logger.debug(`Session updated and cache invalidated: ${sessionId}`);
      return session;
    } catch (error) {
      logger.error(`Error updating session: ${error.message}`);
      throw error;
    }
  }

  /**
   * Update session activity timestamp
   */
  static async updateSessionActivity(tokenOrHash) {
    try {
      const isHex64 = (s) =>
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
        }
      );

      if (updatedCount > 0) {
        // Invalidate cache to ensure fresh data on next lookup
        this.invalidateSessionCache(tokenHash);
        logger.debug(`Session activity updated for token hash`);
        return true;
      }

      return false;
    } catch (error) {
      logger.error(`Error updating session activity: ${error.message}`);
      return false;
    }
  }

  /**
   * Invalidate session cache
   */
  static invalidateSessionCache(tokenOrHash, refreshTokenOrHash) {
    const isHex64 = (s) =>
      typeof s === "string" && s.length === 64 && /^[a-f0-9]+$/i.test(s);

    if (tokenOrHash) {
      const tokenKey = `session:token:${
        isHex64(tokenOrHash) ? tokenOrHash : sha256Hex(tokenOrHash)
      }`;
      sessionCache.del(tokenKey);
      cacheStats.deletes++;
    }

    if (refreshTokenOrHash) {
      const refreshKey = `session:refresh:${
        isHex64(refreshTokenOrHash)
          ? refreshTokenOrHash
          : sha256Hex(refreshTokenOrHash)
      }`;
      sessionCache.del(refreshKey);
      cacheStats.deletes++;
    }
  }

  /**
   * Deactivate session with cache cleanup
   */
  static async deactivateSession(sessionId) {
    try {
      const session = await Session.findByPk(sessionId);
      if (!session) {
        return false;
      }

      // Deactivate session
      await session.update({ is_active: false });

      // Clean up cache
      this.invalidateSessionCache(
        session.token_hash,
        session.refresh_token_hash
      );

      // Proactively disconnect any active sockets for this user
      try {
        await SessionService.disconnectUserSockets(
          session.user_id,
          "SESSION_REVOKED"
        );
      } catch (e) {
        logger.warn(
          `Failed to disconnect sockets for user ${session.user_id}: ${e.message}`
        );
      }

      logger.info(`Session deactivated: ${sessionId}`);
      return true;
    } catch (error) {
      logger.error(`Error deactivating session: ${error.message}`);
      throw error;
    }
  }

  /**
   * Disconnect all sockets for a user (e.g., after session revocation/logout)
   */
  static async disconnectUserSockets(userId, reason = "SESSION_REVOKED") {
    return disconnectUserSocketsImpl(userId, reason);
  }

  /**
   * Track socket connection for a session
   */
  static async trackSocketConnection(tokenOrHash, socketId) {
    try {
      const isHex64 = (s) =>
        typeof s === "string" && s.length === 64 && /^[a-f0-9]+$/i.test(s);
      
      const tokenHash = isHex64(tokenOrHash) ? tokenOrHash : sha256Hex(tokenOrHash);
      const now = new Date();

      // Update session with socket connection info
      const [updatedCount] = await Session.update(
        { 
          last_activity: now,
          socket_connected: true,
          socket_id: socketId
        },
        {
          where: {
            token_hash: tokenHash,
            is_active: true,
          },
        }
      );

      if (updatedCount > 0) {
        // Invalidate cache to ensure fresh data
        this.invalidateSessionCache(tokenHash);
        logger.debug(`Socket connection tracked for session with token hash`);
        return true;
      }

      return false;
    } catch (error) {
      logger.error(`Error tracking socket connection: ${error.message}`);
      return false;
    }
  }

  /**
   * Track socket disconnection for a session
   */
  static async trackSocketDisconnection(tokenOrHash) {
    try {
      const isHex64 = (s) =>
        typeof s === "string" && s.length === 64 && /^[a-f0-9]+$/i.test(s);
      
      const tokenHash = isHex64(tokenOrHash) ? tokenOrHash : sha256Hex(tokenOrHash);
      const now = new Date();

      // Update session to mark socket as disconnected
      const [updatedCount] = await Session.update(
        { 
          last_activity: now,
          socket_connected: false,
          socket_id: null
        },
        {
          where: {
            token_hash: tokenHash,
            is_active: true,
          },
        }
      );

      if (updatedCount > 0) {
        // Invalidate cache to ensure fresh data
        this.invalidateSessionCache(tokenHash);
        logger.debug(`Socket disconnection tracked for session with token hash`);
        return true;
      }

      return false;
    } catch (error) {
      logger.error(`Error tracking socket disconnection: ${error.message}`);
      return false;
    }
  }

  /**
   * Get sessions with active socket connections
   */
  static async getActiveSocketSessions() {
    try {
      const sessions = await Session.findAll({
        where: {
          is_active: true,
          socket_connected: true,
          socket_id: { [Op.ne]: null }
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
      logger.error(`Error getting active socket sessions: ${error.message}`);
      throw error;
    }
  }

  /**
   * Clean up expired sessions
   */
  static async cleanupExpiredSessions() {
    try {
      const now = new Date();

      // Find potentially expired sessions
      const potentiallyExpiredSessions = await Session.findAll({
        where: {
          [Op.or]: [
            { expires_at: { [Op.lt]: now } },
            {
              is_active: true,
              last_activity: {
                [Op.lt]: new Date(now.getTime() - 24 * 60 * 60 * 1000), // 24 hours ago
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

      // Import SocketCore to check active connections
      const { SocketCore } = await import('../socket/core/SocketCore.js');
      const socketCore = SocketCore.getInstance();
      
      // Filter out sessions with active socket connections
      const expiredSessions = [];
      const protectedSessions = [];
      
      for (const session of potentiallyExpiredSessions) {
        // Check if user has active socket connections
        const hasActiveConnection = socketCore && socketCore.isUserConnected(session.user_id);
        
        if (hasActiveConnection) {
          // User has active socket connection, protect this session
          protectedSessions.push(session);
          logger.debug(`Protecting session for user ${session.user_id} due to active socket connection`);
        } else {
          // No active connection, mark for cleanup
          expiredSessions.push(session);
        }
      }
      
      // Update last_activity for protected sessions to prevent future cleanup
      if (protectedSessions.length > 0) {
        const protectedIds = protectedSessions.map(s => s.id);
        await Session.update(
          { last_activity: now },
          {
            where: {
              id: { [Op.in]: protectedIds }
            }
          }
        );
        logger.info(`Protected ${protectedSessions.length} sessions with active socket connections`);
      }

      if (expiredSessions.length === 0) {
        logger.debug("No expired sessions found");
        return { cleaned: 0 };
      }

      // Clean up cache for expired sessions
      expiredSessions.forEach((session) => {
        this.invalidateSessionCache(
          session.token_hash,
          session.refresh_token_hash
        );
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
        }
      );

      // Proactively disconnect sockets for users with expired sessions
      try {
        const userIds = Array.from(
          new Set(expiredSessions.map((s) => s.user_id).filter(Boolean))
        );
        for (const uid of userIds) {
          await SessionService.disconnectUserSockets(uid, "SESSION_EXPIRED");
        }
      } catch (e) {
        logger.warn(
          `Failed to disconnect sockets for expired sessions: ${e.message}`
        );
      }

      logger.info(`Cleaned up ${cleanedCount[0]} expired sessions`);
      return { cleaned: cleanedCount[0] };
    } catch (error) {
      logger.error(`Error cleaning up expired sessions: ${error.message}`);
      throw error;
    }
  }

  /**
   * Clean up old inactive sessions (hard delete)
   */
  static async cleanupOldSessions(daysOld = 30) {
    try {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - daysOld);

      const deletedCount = await Session.destroy({
        where: {
          is_active: false,
          updatedAt: {
            [Op.lt]: cutoffDate,
          },
        },
      });

      logger.info(`Permanently deleted ${deletedCount} old inactive sessions`);
      return { deleted: deletedCount };
    } catch (error) {
      logger.error(`Error cleaning up old sessions: ${error.message}`);
      throw error;
    }
  }

  /**
   * Get session statistics
   */
  static async getSessionStats() {
    try {
      const stats = await Session.findAll({
        attributes: [
          [Session.sequelize.fn("COUNT", Session.sequelize.col("id")), "total"],
          [
            Session.sequelize.fn(
              "COUNT",
              Session.sequelize.literal("CASE WHEN is_active = true THEN 1 END")
            ),
            "active",
          ],
          [
            Session.sequelize.fn(
              "COUNT",
              Session.sequelize.literal(
                "CASE WHEN expires_at > NOW() THEN 1 END"
              )
            ),
            "valid",
          ],
        ],
        raw: true,
      });

      return {
        database: stats[0],
        cache: {
          keys: sessionCache.keys().length,
          stats: cacheStats,
        },
      };
    } catch (error) {
      logger.error(`Error getting session stats: ${error.message}`);
      throw error;
    }
  }

  /**
   * Clear all session cache
   */
  static clearCache() {
    sessionCache.flushAll();
    cacheStats = { hits: 0, misses: 0, sets: 0, deletes: 0 };
    logger.info("Session cache cleared");
  }
}

/**
 * Initialize session cleanup scheduler
 */
export const initSessionCleanup = () => {
  // Clean up expired sessions every 30 minutes
  setInterval(async () => {
    try {
      await SessionService.cleanupExpiredSessions();
    } catch (error) {
      logger.error(`Scheduled session cleanup failed: ${error.message}`);
    }
  }, 30 * 60 * 1000); // 30 minutes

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
      } catch (error) {
        logger.error(`Scheduled old session cleanup failed: ${error.message}`);
      }

      // Schedule next cleanup in 24 hours
      setInterval(async () => {
        try {
          await SessionService.cleanupOldSessions();
        } catch (error) {
          logger.error(
            `Scheduled old session cleanup failed: ${error.message}`
          );
        }
      }, 24 * 60 * 60 * 1000); // 24 hours
    }, msUntil2AM);
  };

  scheduleOldSessionCleanup();

  logger.info("Session cleanup scheduler initialized");
};

export default SessionService;
