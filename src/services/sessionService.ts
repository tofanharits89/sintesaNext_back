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

// Session cache with optimized TTL strategies
const sessionCache = new NodeCache({
  stdTTL: 1800, // 30 minutes (aligned with frontend cache)
  checkperiod: 300, // Check for expired keys every 5 minutes
  useClones: false, // Better performance for objects
  maxKeys: 10000, // Limit memory usage
  deleteOnExpire: true, // Auto cleanup
});

// Short-lived cache for frequently accessed sessions (auth verification)
const authCache = new NodeCache({
  stdTTL: 30, // 30 seconds for auth verification
  checkperiod: 60, // Check every minute
  useClones: false,
  maxKeys: 5000,
  deleteOnExpire: true,
});

// Configuration constants
const SESSION_CLEANUP_CONFIG = {
  INACTIVE_SESSION_THRESHOLD_HOURS: 24, // Hours of inactivity before session is eligible for cleanup
  EXPIRED_SESSION_GRACE_PERIOD_MINUTES: 5, // Grace period for expired sessions
};

// Cache statistics
let cacheStats: SessionCacheStats = {
  hits: 0,
  misses: 0,
  sets: 0,
  deletes: 0,
};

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
    try {
      const tokenHash = sha256Hex(token);
      const authKey = `auth:${tokenHash}`;

      // Check short-lived auth cache first
      let authResult = authCache.get<any>(authKey);
      if (authResult) {
        cacheStats.hits++;
        return authResult;
      }

      cacheStats.misses++;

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

      const result = {
        valid: !!(session && session.user && session.user.status === "active"),
        userId: session?.user?.id,
        role: session?.user?.role,
      };

      // Cache auth result for 30 seconds
      authCache.set(authKey, result, 30);
      cacheStats.sets++;

      return result;
    } catch (error: any) {
      logger.error(`Error verifying auth token: ${error.message}`);
      return { valid: false };
    }
  }

  /**
   * Get session by token with caching
   */
  static async getSessionByToken(token: string): Promise<any> {
    try {
      const tokenHash = sha256Hex(token);
      const cacheKey = `session:token:${tokenHash}`;

      // Try cache first
      let session = sessionCache.get<any>(cacheKey);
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
        // Cache the session with 30-minute TTL (aligned with frontend)
        sessionCache.set(cacheKey, session, 1800); // 30 minutes
        cacheStats.sets++;
        logger.debug(`Session cached for token hash lookup`);
      }

      return session;
    } catch (error: any) {
      logger.error(`Error getting session by token: ${error.message}`);
      throw error;
    }
  }

  /**
   * Get session by refresh token with caching
   */
  static async getSessionByRefreshToken(refreshToken: string): Promise<any> {
    try {
      const refreshHash = sha256Hex(refreshToken);
      const cacheKey = `session:refresh:${refreshHash}`;

      // Try cache first
      let session = sessionCache.get<any>(cacheKey);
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
        // Cache the session with 30-minute TTL (aligned with frontend)
        sessionCache.set(cacheKey, session, 1800); // 30 minutes
        cacheStats.sets++;
        logger.debug(`Session cached for refresh token`);
      }

      return session;
    } catch (error: any) {
      logger.error(`Error getting session by refresh token: ${error.message}`);
      throw error;
    }
  }

  /**
   * Update session with cache invalidation
   */
  static async updateSession(sessionId: string, updates: any): Promise<any> {
    try {
      const session = await Session.findByPk(sessionId);
      if (!session) {
        throw new Error("Session not found");
      }

      // Update session
      await session.update(updates);

      // Invalidate cache entries
      this.invalidateSessionCache(session.token_hash, session.refresh_token_hash);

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
        // Invalidate cache to ensure fresh data on next lookup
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
  static getCacheStats(): { session: any; auth: any; stats: SessionCacheStats } {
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
   * Invalidate session cache
   */
  static invalidateSessionCache(tokenOrHash?: string, refreshTokenOrHash?: string): void {
    const isHex64 = (s: string): boolean =>
      typeof s === "string" && s.length === 64 && /^[a-f0-9]+$/i.test(s);

    if (tokenOrHash) {
      const tokenHash = isHex64(tokenOrHash) ? tokenOrHash : sha256Hex(tokenOrHash);
      const tokenKey = `session:token:${tokenHash}`;
      const authKey = `auth:${tokenHash}`;

      sessionCache.del(tokenKey);
      authCache.del(authKey); // Also invalidate auth cache
      cacheStats.deletes += 2;
    }

    if (refreshTokenOrHash) {
      const refreshHash = isHex64(refreshTokenOrHash)
        ? refreshTokenOrHash
        : sha256Hex(refreshTokenOrHash);
      const refreshKey = `session:refresh:${refreshHash}`;

      sessionCache.del(refreshKey);
      cacheStats.deletes++;
    }
  }

  /**
   * Deactivate session with cache cleanup
   */
  static async deactivateSession(sessionId: string): Promise<boolean> {
    try {
      const session = await Session.findByPk(sessionId);
      if (!session) {
        return false;
      }

      // Deactivate session
      await session.update({ is_active: false });

      // Clean up cache
      this.invalidateSessionCache(session.token_hash, session.refresh_token_hash);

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
        // Invalidate cache to ensure fresh data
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
        // Invalidate cache to ensure fresh data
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
        const { socketCore: socketCoreInstance } = await import("../socket/core/SocketCore.js");
        socketCore = socketCoreInstance;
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

  /**
   * Clear all session cache
   */
  static clearCache(): void {
    sessionCache.flushAll();
    cacheStats = { hits: 0, misses: 0, sets: 0, deletes: 0 };
    logger.info("Session cache cleared");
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
