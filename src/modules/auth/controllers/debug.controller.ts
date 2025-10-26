/**
 * Debug Controller
 * Admin-only endpoints for debugging session state
 */

import type { Request, Response } from "express";
import { Op } from "sequelize";
import logger from "../../../config/logger.js";
import { ValidationError, AuthenticationError } from "../../../utils/standardErrors.js";
import { sendSuccess } from "../../../utils/responseHelpers.js";
import { sessionCache } from "../services/session/config.js";

/**
 * Debug endpoint: Compare Redis mappings vs DB sessions
 * Admin only - helps diagnose "multiple sessions" confusion
 */
export const debugSessionState = async (req: Request, res: Response) => {
  try {
    const userId = req.query.userId as string | undefined;
    
    if (!userId) {
      throw new ValidationError("userId query parameter required");
    }

    // Get Redis mappings
    let redisUserSession: string | null = null;
    let redisUserRefresh: string | null = null;
    let redisTokenActive: string | null = null;

    try {
      const userSessionValue = await sessionCache.get(`user_session:${userId}`);
      redisUserSession = typeof userSessionValue === "string" ? userSessionValue : null;
      
      const userRefreshValue = await sessionCache.get(`user_refresh:${userId}`);
      redisUserRefresh = typeof userRefreshValue === "string" ? userRefreshValue : null;
      
      if (redisUserSession) {
        const tokenActiveValue = await sessionCache.get(`token_active:${redisUserSession}`);
        redisTokenActive = typeof tokenActiveValue === "string" ? tokenActiveValue : null;
      }
    } catch (cacheErr: any) {
      logger.warn(`Failed to read Redis mappings: ${cacheErr.message}`);
    }

    // Get DB sessions
    const { Session } = await import("../../../models/index.js");
    const dbSessions = await Session.findAll({
      where: { user_id: userId },
      order: [["last_activity", "DESC"]],
      limit: 10,
    });

    const dbSessionsSummary = dbSessions.map((s: any) => ({
      id: s.id,
      tokenHash: s.token_hash ? `${s.token_hash.slice(0, 12)}...` : null,
      refreshHash: s.refresh_token_hash ? `${s.refresh_token_hash.slice(0, 12)}...` : null,
      isActive: s.is_active,
      lastActivity: s.last_activity,
      expiresAt: s.expires_at,
      ipAddress: s.ip_address,
      userAgent: s.user_agent?.slice(0, 50),
    }));

    return sendSuccess(res, {
      userId,
      redis: {
        userSession: redisUserSession ? `${redisUserSession.slice(0, 12)}...` : null,
        userRefresh: redisUserRefresh ? `${redisUserRefresh.slice(0, 12)}...` : null,
        tokenActive: redisTokenActive,
        consistent: redisTokenActive === userId,
      },
      database: {
        totalSessions: dbSessions.length,
        activeSessions: dbSessions.filter((s: any) => s.is_active).length,
        sessions: dbSessionsSummary,
      },
      analysis: {
        redisDbMatch: dbSessions.some((s: any) => 
          s.token_hash === redisUserSession && s.is_active
        ),
        multipleActiveSessions: dbSessions.filter((s: any) => s.is_active).length > 1,
        recommendation: dbSessions.filter((s: any) => s.is_active).length > 1
          ? "Multiple active sessions in DB - consider enabling AUTH_DB_CLEANUP_ON_MISMATCH=1"
          : "Session state looks clean",
      },
    });
  } catch (error: any) {
    if (error instanceof ValidationError) {
      throw error;
    }
    logger.error("Debug session state failed:", error);
    throw new AuthenticationError("Failed to debug session state");
  }
};