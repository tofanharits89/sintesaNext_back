import type { Request } from "express";
import { SessionService } from "../services/session.service.js";
import { verifyAccessToken } from "../../../utils/jwt.js";
import logger from "../../../config/logger.js";
import { Op } from "sequelize";
import { User, Session } from "../../../models/index.js";
import { AuthenticationError, NotFoundError } from "../../../utils/standardErrors.js";
import { mapUserFieldsToFrontend } from "../../../utils/fieldMapper.js";
import { generateDeviceFingerprint } from "../../../utils/deviceFingerprint.js";
import crypto from "crypto";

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
    const startTime = Date.now();
    const tokenHash = token ? crypto.createHash("sha256").update(token).digest("hex") : null;

    try {
      logger.info(`[Session Validation Light] ========== STARTING VALIDATION ==========`, {
        hasToken: !!token,
        tokenLength: token?.length || 0,
        tokenHash: tokenHash?.substring(0, 12) + "...",
        timestamp: new Date().toISOString(),
      });

      if (!token) {
        logger.warn(`[Session Validation Light] ❌ FAILED: No token provided`);
        return { success: false, reason: "NO_TOKEN" };
      }

      // Verify JWT
      logger.info(`[Session Validation Light] Step 1: Verifying JWT...`);
      let validation;
      try {
        validation = await verifyAccessToken(token);
      } catch (jwtError: any) {
        // JWT verification failed - log and return immediately without triggering any background operations
        logger.warn(`[Session Validation Light] ❌ FAILED: JWT verification failed`, {
          error: jwtError.message,
          type: jwtError.type || jwtError.name,
          tokenHash: tokenHash?.substring(0, 12) + "...",
        });
        return { success: false, reason: "INVALID_JWT", error: jwtError.message };
      }
      const payload = (validation as any)?.payload || null;

      logger.info(`[Session Validation Light] Step 1 Result: JWT verification`, {
        hasPayload: !!payload,
        userId: payload?.userId,
        username: payload?.username,
        role: payload?.role,
        iat: payload?.iat,
        exp: payload?.exp,
        tokenAge: payload?.iat ? Date.now() - payload.iat * 1000 : null,
      });

      if (!payload) {
        logger.warn(
          `[Session Validation Light] ❌ FAILED: No payload from JWT verification - token might be invalid or expired`,
        );
        return { success: false, reason: "INVALID_JWT" };
      }

      // Check session exists and is active
      logger.info(`[Session Validation Light] Step 2: Looking up session in database...`, {
        userId: payload.userId,
        tokenHash: tokenHash?.substring(0, 12) + "...",
      });

      const session = await SessionService.getSessionByToken(token);

      logger.info(`[Session Validation Light] Step 2 Result: Session lookup`, {
        hasSession: !!session,
        sessionId: session?.id,
        isActive: session?.is_active,
        isActiveType: typeof session?.is_active,
        expiresAt: session?.expires_at,
        userId: session?.user_id,
        createdAt: session?.created_at,
        lastActivity: session?.last_activity,
      });

      const isActive =
        session?.is_active === true || session?.is_active === 1 || session?.is_active === "1";

      if (!session) {
        logger.warn(`[Session Validation Light] ❌ FAILED: Session not found in database`, {
          userId: payload.userId,
          tokenHash: tokenHash?.substring(0, 12) + "...",
          reason: "SESSION_NOT_FOUND",
        });

        // Retry for fresh tokens (< 2 seconds old)
        const now = Date.now();
        const tokenAge = payload.iat * 1000 ? now - payload.iat * 1000 : Infinity;

        if (tokenAge < 2000) {
          logger.info(
            `[Session Validation Light] 🔄 RETRY: Fresh token detected (age: ${tokenAge}ms), retrying after 100ms...`,
          );
          await new Promise((resolve) => setTimeout(resolve, 100));

          const retrySession = await SessionService.getSessionByToken(token);
          const retryIsActive =
            retrySession?.is_active === true ||
            retrySession?.is_active === 1 ||
            retrySession?.is_active === "1";

          logger.info(`[Session Validation Light] 🔄 RETRY Result:`, {
            hasSession: !!retrySession,
            sessionId: retrySession?.id,
            isActive: retryIsActive,
            userId: retrySession?.user_id,
          });

          if (retrySession && retryIsActive) {
            await this.updateSessionActivity(token, retrySession);
            logger.info(`[Session Validation Light] ✅ SUCCESS (after retry): Session validated`, {
              sessionId: retrySession.id,
              userId: payload.userId,
              duration: Date.now() - startTime + "ms",
            });
            return {
              success: true,
              data: { userId: payload.userId, sessionId: retrySession.id },
            };
          } else {
            logger.warn(
              `[Session Validation Light] ❌ FAILED (after retry): Session still not found or inactive`,
            );
          }
        }

        return { success: false, reason: "SESSION_NOT_FOUND" };
      }

      if (!isActive) {
        logger.warn(`[Session Validation Light] ❌ FAILED: Session exists but is INACTIVE`, {
          sessionId: session.id,
          userId: payload.userId,
          isActiveRaw: session.is_active,
          isActiveType: typeof session.is_active,
          reason: "SESSION_INACTIVE",
        });

        // Retry for fresh tokens
        const now = Date.now();
        const tokenAge = payload.iat * 1000 ? now - payload.iat * 1000 : Infinity;

        if (tokenAge < 2000) {
          logger.info(
            `[Session Validation Light] 🔄 RETRY: Fresh token with inactive session (age: ${tokenAge}ms), retrying...`,
          );
          await new Promise((resolve) => setTimeout(resolve, 100));

          const retrySession = await SessionService.getSessionByToken(token);
          const retryIsActive =
            retrySession?.is_active === true ||
            retrySession?.is_active === 1 ||
            retrySession?.is_active === "1";

          logger.info(`[Session Validation Light] 🔄 RETRY Result:`, {
            hasSession: !!retrySession,
            sessionId: retrySession?.id,
            isActive: retryIsActive,
          });

          if (retrySession && retryIsActive) {
            await this.updateSessionActivity(token, retrySession);
            logger.info(`[Session Validation Light] ✅ SUCCESS (after retry): Session now active`, {
              sessionId: retrySession.id,
              userId: payload.userId,
              duration: Date.now() - startTime + "ms",
            });
            return {
              success: true,
              data: { userId: payload.userId, sessionId: retrySession.id },
            };
          }
        }

        return { success: false, reason: "SESSION_INACTIVE" };
      }

      // Update session activity
      await this.updateSessionActivity(token, session);

      logger.info(`[Session Validation Light] ✅ SUCCESS: Session validated successfully`, {
        sessionId: session.id,
        userId: payload.userId,
        duration: Date.now() - startTime + "ms",
      });

      return {
        success: true,
        data: { userId: payload.userId, sessionId: session.id },
      };
    } catch (error: any) {
      logger.error(`[Session Validation Light] ❌ EXCEPTION: Validation failed with error`, {
        error: error.message,
        stack: error.stack,
        tokenHash: tokenHash?.substring(0, 12) + "...",
        duration: Date.now() - startTime + "ms",
      });
      return { success: false, reason: "EXCEPTION", error: error.message };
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
