/**
 * Session Management API Routes
 * Provides endpoints for session monitoring, statistics, and management
 */

import express, { Request, Response } from "express";
import { authenticate } from "../middleware/auth.js";
import { SessionService } from "../services/sessionService.js";
import { Session } from "../models/index.js";
import logger from "../config/logger.js";
import Redis from "ioredis";

// Extend Request interface to include user property
interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    role: string;
    username?: string;
  };
  authSession?: {
    id: string;
    lastActivity: Date;
  };
}

// Session statistics interface
interface SessionStats {
  totalSessions: number;
  activeSessions: number;
  expiredSessions: number;
  averageSessionDuration: number;
  peakConcurrentSessions: number;
  lastCleanup: string;
}

// Session data interface
interface SessionData {
  sessionId: string;
  userId: string;
  username?: string;
  createdAt: string;
  lastActivity: string;
  ipAddress?: string;
  userAgent?: string;
  isActive: boolean;
}

const router = express.Router();

/**
 * Get session statistics
 * GET /api/v1/sessions/stats
 */
router.get("/stats", authenticate, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    // Only allow admins to view session statistics
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Insufficient permissions to view session statistics",
      });
    }

    let redisClient: any;
    try {
      redisClient = new (Redis as any)(process.env.REDIS_URL || "redis://localhost:6379");

      // Get all session keys
      const sessionKeys = await redisClient.keys("session:*");
      const totalSessions = sessionKeys.length;

      // Count active sessions (simplified - in production, you'd check expiration)
      const activeSessions = totalSessions; // Simplified for now

      // Mock statistics - in production, these would be calculated from actual data
      const stats: SessionStats = {
        totalSessions,
        activeSessions,
        expiredSessions: 0, // Would be calculated from expired sessions
        averageSessionDuration: 3600, // 1 hour in seconds
        peakConcurrentSessions: Math.max(totalSessions, 10),
        lastCleanup: new Date().toISOString(),
      };

      logger.info(`Session statistics requested by admin user ${req.user.id}`);

      res.json({
        success: true,
        data: stats,
        timestamp: new Date().toISOString(),
      });
    } finally {
      if (redisClient) await redisClient.quit();
    }
  } catch (error: any) {
    logger.error("Error getting session statistics:", error);
    res.status(500).json({
      success: false,
      message: "Failed to retrieve session statistics",
      error: error.message,
    });
  }
});

/**
 * Get current user session info
 * GET /api/v1/sessions/current
 */
router.get("/current", authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    const sessionData: Partial<SessionData> = {
      userId: req.user.id,
      username: req.user.username,
      lastActivity: new Date().toISOString(),
      ipAddress: req.ip || req.connection.remoteAddress,
      userAgent: req.get("User-Agent"),
      isActive: true,
    };

    logger.info(`Current session info requested by user ${req.user.id}`);

    res.json({
      success: true,
      data: sessionData,
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    logger.error("Error getting current session info:", error);
    res.status(500).json({
      success: false,
      message: "Failed to retrieve current session information",
      error: error.message,
    });
  }
});

/**
 * Get all active sessions (admin only)
 * GET /api/v1/sessions/active
 */
router.get("/active", authenticate, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    // Only allow admins to view all active sessions
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Insufficient permissions to view active sessions",
      });
    }

    let redisClient: any;
    try {
      redisClient = new (Redis as any)(process.env.REDIS_URL || "redis://localhost:6379");

      // Get all session keys
      const sessionKeys = await redisClient.keys("session:*");

      // Get session data for each key
      const sessions: SessionData[] = [];
      for (const key of sessionKeys.slice(0, 100)) {
        // Limit to 100 sessions
        try {
          const sessionData = await redisClient.get(key);
          if (sessionData) {
            const parsed = JSON.parse(sessionData);
            sessions.push({
              sessionId: key.replace("session:", ""),
              userId: parsed.userId || "unknown",
              username: parsed.username || "unknown",
              createdAt: parsed.createdAt || new Date().toISOString(),
              lastActivity: parsed.lastActivity || new Date().toISOString(),
              ipAddress: parsed.ipAddress,
              userAgent: parsed.userAgent,
              isActive: true,
            });
          }
        } catch (parseError) {
          // Skip invalid session data
          continue;
        }
      }

      logger.info(`Active sessions list requested by admin user ${req.user.id}`, {
        sessionCount: sessions.length,
      });

      res.json({
        success: true,
        data: {
          sessions,
          totalCount: sessionKeys.length,
          displayedCount: sessions.length,
        },
        timestamp: new Date().toISOString(),
      });
    } finally {
      if (redisClient) await redisClient.quit();
    }
  } catch (error: any) {
    logger.error("Error getting active sessions:", error);
    res.status(500).json({
      success: false,
      message: "Failed to retrieve active sessions",
      error: error.message,
    });
  }
});

/**
 * Terminate a specific session (admin only)
 * DELETE /api/v1/sessions/:sessionId
 */
router.delete("/:sessionId", authenticate, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    const { sessionId } = req.params;

    // Only allow admins to terminate sessions, or users to terminate their own
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Insufficient permissions to terminate sessions",
      });
    }

    let redisClient: any;
    try {
      redisClient = new (Redis as any)(process.env.REDIS_URL || "redis://localhost:6379");

      const sessionKey = `session:${sessionId}`;
      const deleted = await redisClient.del(sessionKey);

      if (deleted === 0) {
        return res.status(404).json({
          success: false,
          message: "Session not found",
        });
      }

      logger.info(`Session terminated by admin user ${req.user.id}`, {
        terminatedSessionId: sessionId,
      });

      res.json({
        success: true,
        message: "Session terminated successfully",
        data: {
          sessionId,
          terminatedAt: new Date().toISOString(),
        },
      });
    } finally {
      if (redisClient) await redisClient.quit();
    }
  } catch (error: any) {
    logger.error("Error terminating session:", error);
    res.status(500).json({
      success: false,
      message: "Failed to terminate session",
      error: error.message,
    });
  }
});

/**
 * Cleanup expired sessions (admin only)
 * POST /api/v1/sessions/cleanup
 */
router.post("/cleanup", authenticate, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    // Only allow admins to cleanup sessions
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Insufficient permissions to cleanup sessions",
      });
    }

    let redisClient: any;
    try {
      redisClient = new (Redis as any)(process.env.REDIS_URL || "redis://localhost:6379");

      // Get all session keys
      const sessionKeys = await redisClient.keys("session:*");
      let cleanedCount = 0;

      // Check each session for expiration (simplified logic)
      for (const key of sessionKeys) {
        try {
          const ttl = await redisClient.ttl(key);
          if (ttl === -1) {
            // Session without expiration - set a default TTL
            await redisClient.expire(key, 86400); // 24 hours
          } else if (ttl === -2) {
            // Key doesn't exist (already expired)
            cleanedCount++;
          }
        } catch (error) {
          // Skip problematic keys
          continue;
        }
      }

      logger.info(`Session cleanup performed by admin user ${req.user.id}`, {
        totalSessions: sessionKeys.length,
        cleanedSessions: cleanedCount,
      });

      res.json({
        success: true,
        message: "Session cleanup completed",
        data: {
          totalSessions: sessionKeys.length,
          cleanedSessions: cleanedCount,
          cleanupTime: new Date().toISOString(),
        },
      });
    } finally {
      if (redisClient) {
        await redisClient.quit();
      }
    }
  } catch (error: any) {
    logger.error("Error during session cleanup:", error);
    res.status(500).json({
      success: false,
      message: "Failed to cleanup sessions",
      error: error.message,
    });
  }
});

/**
 * Logout current user (terminate current session)
 * POST /api/v1/sessions/logout
 */
router.post("/logout", authenticate, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const userId = req.user.id;
    const sessionId = req.authSession?.id;

    // Invalidate session in database and cache
    if (sessionId) {
      try {
        // Deactivate current session
        await Session.update({ is_active: false }, { where: { id: sessionId, user_id: userId } });

        // Invalidate cache for logout event
        await SessionService.invalidateCacheOnLogoutEvent(userId, sessionId, undefined);

        logger.info(`Session ${sessionId} deactivated for user ${userId}`);
      } catch (error: any) {
        logger.error(`Failed to deactivate session: ${error.message}`);
      }
    }

    // Clear the session cookie
    res.clearCookie("sessionToken", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
    });

    // Clear access token cookie
    res.clearCookie("accessToken", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
    });

    // Clear refresh token cookie if it exists
    res.clearCookie("refreshToken", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
    });

    logger.info(`User ${req.user.id} logged out successfully`);

    res.json({
      success: true,
      message: "Logged out successfully",
      data: {
        logoutTime: new Date().toISOString(),
      },
    });
  } catch (error: any) {
    logger.error("Error during logout:", error);
    res.status(500).json({
      success: false,
      message: "Failed to logout",
      error: error.message,
    });
  }
});

export default router;
