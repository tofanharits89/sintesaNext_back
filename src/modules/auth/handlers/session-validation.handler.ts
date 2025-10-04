import type { Request } from "express";
import { SessionService } from "../services/session.service.js";
import { verifyAccessToken } from "../../../utils/jwt.js";
import logger from "../../../config/logger.js";
import { Op } from "sequelize";
import { User, Session } from "../../../models/index.js";
import { AuthenticationError, NotFoundError } from "../../../utils/standardErrors.js";
import { mapUserFieldsToFrontend } from "../../../utils/fieldMapper.js";
import { generateDeviceFingerprint } from "../../../utils/deviceFingerprint.js";

export class SessionValidationHandler {
  /**
   * Validate session from database
   */
  static async validateSessionFromDb(
    sessionId: string,
    tokenHash?: string,
  ): Promise<{ valid: boolean; session?: any }> {
    logger.info(`[Session Validation] Fetching session ${sessionId} from database...`);

    const session = await (Session as any).findByPk(sessionId, {
      attributes: ["id", "is_active", "expires_at", "token_hash", "user_id"],
    });

    logger.info(`[Session Validation] Database session result:`, {
      found: !!session,
      sessionId: session?.id,
      isActive: session?.is_active,
      expiresAt: session?.expires_at,
      tokenHashMatch: tokenHash && session?.token_hash ? tokenHash === session.token_hash : "N/A",
    });

    if (
      !session ||
      session.is_active !== true ||
      (session.expires_at && new Date(session.expires_at) <= new Date())
    ) {
      logger.warn(`[Session Validation] Session validation failed:`, {
        sessionExists: !!session,
        isActive: session?.is_active,
        isExpired: session?.expires_at ? new Date(session.expires_at) <= new Date() : false,
      });
      return { valid: false };
    }

    if (tokenHash && session.token_hash && session.token_hash !== tokenHash) {
      logger.warn(`[Session Validation] Token hash mismatch`);
      return { valid: false };
    }

    return { valid: true, session };
  }

  /**
   * Validate session by token hash
   */
  static async validateSessionByTokenHash(tokenHash: string): Promise<{ valid: boolean }> {
    logger.info(`[Session Validation] Looking up session by token hash...`);

    const sessionByHash = await (Session as any).findOne({
      where: { token_hash: tokenHash, is_active: true, expires_at: { [Op.gt]: new Date() } },
      attributes: ["id"],
    });

    logger.info(`[Session Validation] Token hash lookup result:`, {
      found: !!sessionByHash,
      sessionId: sessionByHash?.id,
    });

    if (!sessionByHash) {
      logger.warn(`[Session Validation] No active session found for token hash`);
      return { valid: false };
    }

    return { valid: true };
  }

  /**
   * Get current user info with session validation
   */
  static async getCurrentUser(req: Request): Promise<any> {
    logger.info(`[GetMe] Starting validation`);

    if (!(req as any).user) {
      logger.warn(`[GetMe] No user in request`);
      throw new AuthenticationError("Not authenticated");
    }

    const currentSessionId: string | undefined = (req as any).authSession?.id;
    const tokenHash: string | undefined = (req as any).tokenHash;

    // Validate session
    if (currentSessionId) {
      const { valid } = await this.validateSessionFromDb(currentSessionId, tokenHash);
      if (!valid) {
        throw new AuthenticationError("Invalid or expired session");
      }
    } else if (tokenHash) {
      const { valid } = await this.validateSessionByTokenHash(tokenHash);
      if (!valid) {
        throw new AuthenticationError("Invalid or expired session");
      }
    }

    // Get fresh user data
    const user = await (User as any).findByPk((req as any).user.id);

    if (!user) {
      throw new NotFoundError("User not found");
    }

    return mapUserFieldsToFrontend(typeof user.toJSON === "function" ? user.toJSON() : user);
  }

  /**
   * Fast auth verification with cache
   */
  static async verifyAuthFast(token: string, req: Request): Promise<any> {
    const deviceInfo = generateDeviceFingerprint(req);
    const authResult = await SessionService.verifyAuthToken(token, {
      deviceFingerprint: deviceInfo.fingerprint,
    });

    if (!authResult.valid) {
      return { valid: false };
    }

    return {
      valid: true,
      userId: authResult.userId,
      role: authResult.role,
    };
  }

  /**
   * Lightweight session validation for middleware
   */
  static async validateSessionLight(token: string, req: Request): Promise<any> {
    try {
      // Verify JWT
      const validation = await verifyAccessToken(token);
      const payload = (validation as any)?.payload || null;

      if (!payload) {
        return { success: false };
      }

      // Check session exists and is active
      const session = await SessionService.getSessionByToken(token);

      const isActive =
        session?.is_active === true || session?.is_active === 1 || session?.is_active === "1";

      if (!session || !isActive) {
        // Retry for fresh tokens (< 2 seconds old)
        const now = Date.now();
        const tokenAge = payload.iat * 1000 ? now - payload.iat * 1000 : Infinity;

        if (tokenAge < 2000) {
          await new Promise((resolve) => setTimeout(resolve, 100));

          const retrySession = await SessionService.getSessionByToken(token);
          const retryIsActive =
            retrySession?.is_active === true ||
            retrySession?.is_active === 1 ||
            retrySession?.is_active === "1";

          if (retrySession && retryIsActive) {
            await this.updateSessionActivity(token, retrySession);
            return {
              success: true,
              data: { userId: payload.userId, sessionId: retrySession.id },
            };
          }
        }

        return { success: false };
      }

      // Update session activity
      await this.updateSessionActivity(token, session);

      return {
        success: true,
        data: { userId: payload.userId, sessionId: session.id },
      };
    } catch (error) {
      return { success: false };
    }
  }

  /**
   * Update session activity if needed
   */
  static async updateSessionActivity(token: string, session: any): Promise<void> {
    try {
      const now = new Date();
      const lastActivityTime = new Date(session.last_activity || session.created_at);
      const timeSinceLastActivity = now.getTime() - lastActivityTime.getTime();

      // Only update if at least 1 minute has passed
      if (timeSinceLastActivity > 60000) {
        await SessionService.updateSessionActivity(token);
        logger.debug(`[Session Validation] Session activity updated`, {
          sessionId: session.id,
          timeSinceLastActivity: `${Math.round(timeSinceLastActivity / 1000)}s`,
        });
      }
    } catch (error: any) {
      logger.warn(`[Session Validation] Failed to update session activity`, {
        sessionId: session.id,
        error: error.message,
      });
    }
  }
}
