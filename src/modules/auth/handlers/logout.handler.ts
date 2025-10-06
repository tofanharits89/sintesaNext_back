import type { Request } from "express";
import { SessionService } from "../services/session.service.js";
import { sessionCache, authCache } from "../../../services/redisCache.js";
import logger from "../../../config/logger.js";
import { Session } from "../../../models/index.js";

interface LogoutInput {
  refreshToken?: string;
  sessionId?: string;
  currentSessionId?: string;
  tokenHash?: string;
  userId?: number;
}

interface LogoutResult {
  sessionInvalidated: boolean;
  timestamp: string;
  cacheCleared: boolean;
  warnings?: string[];
}

export class LogoutHandler {
  /**
   * Set cache bypass for logout
   */
  static async setCacheBypass(tokenHash?: string): Promise<void> {
    if (tokenHash) {
      try {
        await SessionService.setCacheBypassForLogout(undefined as any, tokenHash);
      } catch (error: any) {
        logger.warn(`[Logout] Cache bypass failed: ${error.message}`);
        throw error;
      }
    }
  }

  /**
   * Deactivate specific session
   */
  static async deactivateSession(sessionId: string): Promise<void> {
    try {
      await (Session as any).update({ is_active: false }, { where: { id: sessionId } });
    } catch (error: any) {
      logger.error(`Failed to deactivate session ${sessionId}: ${error.message}`);
      throw error;
    }
  }

  /**
   * Deactivate all user sessions
   */
  static async deactivateAllUserSessions(userId: number): Promise<void> {
    try {
      await (Session as any).update({ is_active: false }, { where: { user_id: userId } });
    } catch (error: any) {
      logger.error(`Failed to deactivate all user sessions for ${userId}: ${error.message}`);
      throw error;
    }
  }

  /**
   * Invalidate user cache
   */
  static async invalidateUserCache(
    userId: number,
    sessionId?: string,
    tokenHash?: string,
  ): Promise<void> {
    try {
      await SessionService.invalidateCacheOnLogoutEvent(String(userId) as any, sessionId as any, tokenHash);
    } catch (error: any) {
      logger.warn(`[Logout] Cache invalidation failed: ${error.message}`);
      throw error;
    }
  }

  /**
   * Deactivate session by token hash
   */
  static async deactivateSessionByTokenHash(tokenHash: string): Promise<void> {
    try {
      const sessionByToken = await (Session as any).findOne({
        where: { token_hash: tokenHash },
        attributes: ["id", "user_id", "is_active"],
      });

      if (sessionByToken) {
        await (Session as any).update({ is_active: false }, { where: { id: sessionByToken.id } });
      }
    } catch (error: any) {
      logger.warn(`[Logout] Token-hash lookup failed: ${error.message}`);
    }
  }

  /**
   * Clear specific cache entries
   */
  static clearSpecificCache(tokenHash: string, userId?: number): void {
    try {
      const keys = SessionService.generateCacheKeys(tokenHash, undefined, userId ? String(userId) : undefined);
      sessionCache.del(keys.sessionKey);
      authCache.del(keys.authKey);
      logger.debug(`[Logout] Cleared specific cache entries for token`);
    } catch (cacheError: any) {
      logger.warn(`[Logout] Failed to clear specific cache: ${cacheError.message}`);
    }
  }

  /**
   * Disconnect user sockets
   */
  static async disconnectSockets(userId: number): Promise<void> {
    try {
      await SessionService.disconnectUserSockets(String(userId), "USER_LOGOUT");
      logger.debug(`[Logout] Disconnected sockets for user ${userId}`);
    } catch (socketError: any) {
      logger.warn(`[Logout] Socket disconnection failed: ${socketError.message}`);
    }
  }

  /**
   * Clear CSRF tokens for a session
   */
  static async clearSessionCSRF(sessionId: string, userId?: string): Promise<void> {
    try {
      const { clearSessionCSRF } = await import("../../../utils/csrfUnified.js");
      await clearSessionCSRF(sessionId, userId);
      logger.debug(`[Logout] Cleared CSRF tokens for session`, {
        sessionId: sessionId.substring(0, 8) + '...',
        hasUserId: !!userId
      });
    } catch (error: any) {
      logger.warn(`[Logout] Failed to clear CSRF tokens: ${error.message}`);
      throw error;
    }
  }

  /**
   * Main logout handler
   */
  static async handle(input: LogoutInput, req: Request): Promise<LogoutResult> {
    const logoutErrors: string[] = [];

    logger.info(`[Logout Debug] Starting SYNCHRONOUS logout process`, {
      hasUser: !!input.userId,
      hasSession: !!input.currentSessionId,
      providedSessionId: !!input.sessionId,
      hasTokenHash: !!input.tokenHash,
      userId: input.userId,
    });

    const logoutOperations = [];

    // Operation 1: Set cache bypass
    if (input.tokenHash) {
      logoutOperations.push(
        this.setCacheBypass(input.tokenHash).catch((error: any) => {
          logoutErrors.push(`Cache bypass failed: ${error.message}`);
        }),
      );
    }

    // Operation 2: Deactivate current session
    if (input.currentSessionId) {
      logoutOperations.push(
        this.deactivateSession(input.currentSessionId).catch((error: any) => {
          logoutErrors.push(`Current session deactivation failed: ${error.message}`);
        }),
      );
    }

    // Operation 3: Deactivate all user sessions
    if (input.userId) {
      logoutOperations.push(
        this.deactivateAllUserSessions(input.userId).catch((error: any) => {
          logoutErrors.push(`User sessions deactivation failed: ${error.message}`);
        }),
      );

      // Operation 4: Invalidate user cache
      logoutOperations.push(
        this.invalidateUserCache(input.userId, input.currentSessionId, input.tokenHash).catch(
          (error: any) => {
            logoutErrors.push(`Cache invalidation failed: ${error.message}`);
          },
        ),
      );

      // Operation 5: Clear CSRF tokens for the session
      logoutOperations.push(
        this.clearSessionCSRF(input.sessionId || input.currentSessionId || '', input.userId ? String(input.userId) : undefined).catch((error: any) => {
          logoutErrors.push(`CSRF token clearing failed: ${error.message}`);
        }),
      );
    }

    // Operation 5: Handle session by token hash
    if (!input.userId && input.tokenHash) {
      logoutOperations.push(this.deactivateSessionByTokenHash(input.tokenHash));
    }

    // Wait for all operations
    await Promise.allSettled(logoutOperations);

    // Clear specific cache entries
    if (input.tokenHash) {
      this.clearSpecificCache(input.tokenHash, input.userId);
    }

    // Disconnect sockets
    if (input.userId) {
      await this.disconnectSockets(input.userId);
    }

    logger.info(`[Logout] All SYNCHRONOUS operations completed successfully`);

    return {
      sessionInvalidated: true,
      timestamp: new Date().toISOString(),
      cacheCleared: true,
      ...(logoutErrors.length > 0 && {
        warnings: logoutErrors,
      }),
    };
  }
}
