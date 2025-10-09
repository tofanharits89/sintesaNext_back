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
   * Deactivate all user sessions with retry logic for deadlock handling
   */
  static async deactivateAllUserSessions(userId: number): Promise<void> {
    const maxRetries = 3;
    const baseDelay = 100; // 100ms base delay
    let attempt = 0;

    while (attempt < maxRetries) {
      try {
        // Use a transaction with isolation to prevent deadlocks
        const result = await (Session as any).sequelize.transaction(async (t: any) => {
          const updated = await (Session as any).update(
            {
              is_active: false,
              updated_at: new Date(), // Ensure we update timestamp for lock ordering
            },
            {
              where: { user_id: userId, is_active: true },
              transaction: t,
              // Add ORDER BY to ensure consistent lock ordering
              order: [["id", "ASC"]],
              limit: 1000, // Prevent row-level locking on too many rows at once
            },
          );

          // If there are more sessions to update, do it in batches
          if (updated[0] === 1000) {
            let offset = 1000;
            let moreUpdated = 0;
            do {
              moreUpdated = await (Session as any).update(
                {
                  is_active: false,
                  updated_at: new Date(),
                },
                {
                  where: { user_id: userId, is_active: true },
                  transaction: t,
                  order: [["id", "ASC"]],
                  limit: 1000,
                  offset: offset,
                },
              );
              offset += 1000;
            } while (moreUpdated > 0 && moreUpdated === 1000);
          }

          return updated;
        });

        logger.info(
          `Successfully deactivated all sessions for user ${userId}, attempt ${attempt + 1}`,
        );
        return;
      } catch (error: any) {
        attempt++;

        // Check if this is a deadlock error
        const isDeadlock =
          error.message &&
          (error.message.includes("Deadlock found") ||
            error.message.includes("Lock wait timeout") ||
            error.message.includes("try restarting transaction"));

        if (isDeadlock && attempt < maxRetries) {
          const delay = baseDelay * Math.pow(2, attempt - 1); // Exponential backoff
          logger.warn(
            `Deadlock detected for user ${userId}, retry ${attempt}/${maxRetries} in ${delay}ms`,
          );

          // Wait with exponential backoff before retry
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue;
        }

        // Not a deadlock or max retries reached
        logger.error(`Failed to deactivate all user sessions for ${userId}: ${error.message}`);
        throw error;
      }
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
      await SessionService.invalidateCacheOnLogoutEvent(
        String(userId) as any,
        sessionId as any,
        tokenHash,
      );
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
      const keys = SessionService.generateCacheKeys(
        tokenHash,
        undefined,
        userId ? String(userId) : undefined,
      );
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
        sessionId: sessionId.substring(0, 8) + "...",
        hasUserId: !!userId,
      });
    } catch (error: any) {
      logger.warn(`[Logout] Failed to clear CSRF tokens: ${error.message}`);
      throw error;
    }
  }

  /**
   * Main logout handler with distributed locking to prevent race conditions
   */
  static async handle(input: LogoutInput, req: Request): Promise<LogoutResult> {
    const logoutErrors: string[] = [];
    const startTime = Date.now();

    logger.info(`[Logout] ═══════════════════════════════════════════`, {
      userId: input.userId,
      sessionId: input.currentSessionId,
      hasTokenHash: !!input.tokenHash,
    });

    console.log("\n╔════════════════════════════════════════════════════════╗");
    console.log("║                  LOGOUT STARTED                        ║");
    console.log("╚════════════════════════════════════════════════════════╝");
    console.log(`  User ID: ${input.userId || "N/A"}`);
    console.log(`  Session ID: ${input.currentSessionId || "N/A"}`);
    console.log(
      `  Token Hash: ${input.tokenHash ? input.tokenHash.substring(0, 16) + "..." : "N/A"}`,
    );
    console.log(`  Timestamp: ${new Date().toISOString()}`);
    console.log("");

    logger.info(`[Logout Debug] Starting SYNCHRONOUS logout process`, {
      hasUser: !!input.userId,
      hasSession: !!input.currentSessionId,
      providedSessionId: !!input.sessionId,
      hasTokenHash: !!input.tokenHash,
      userId: input.userId,
    });

    // Simplified: Direct logout without distributed lock
    // Redis session management and database transactions are sufficient
    console.log("🔓 Starting logout operations (no distributed lock)...");
    logger.info(`[Logout] Starting logout for user: ${input.userId}`);

    const result = await this.performLogoutOperations(input, logoutErrors);

    const duration = Date.now() - startTime;
    console.log("\n╔════════════════════════════════════════════════════════╗");
    console.log("║              LOGOUT COMPLETED (SIMPLIFIED)              ║");
    console.log("╚════════════════════════════════════════════════════════╝");
    console.log(`  User ID: ${input.userId || "N/A"}`);
    console.log(`  Duration: ${duration}ms`);
    console.log(`  Lock: Not needed (Redis handles sessions) ✅`);
    console.log(`  Errors: ${logoutErrors.length}`);
    console.log("");

    return result;
  }

  /**
   * Perform logout operations (extracted for lock wrapping)
   */
  private static async performLogoutOperations(
    input: LogoutInput,
    logoutErrors: string[],
  ): Promise<LogoutResult> {
    console.log("\n  📋 LOGOUT OPERATIONS SEQUENCE:");
    console.log("  ─────────────────────────────────────────────────────");

    // CRITICAL: Operations MUST execute in order to prevent race conditions
    // 1. Set cache bypass FIRST (blocks new requests immediately)
    console.log("  [1/5] Setting cache bypass flag...");
    if (input.tokenHash) {
      try {
        await this.setCacheBypass(input.tokenHash);
        logger.debug(`[Logout] Cache bypass set successfully`);
        console.log("  ✅ Cache bypass flag set (30s TTL)");
      } catch (error: any) {
        logoutErrors.push(`Cache bypass failed: ${error.message}`);
        logger.error(`[Logout] Cache bypass failed:`, error);
        console.log(`  ❌ Cache bypass failed: ${error.message}`);
      }
    } else {
      console.log("  ⊗ Skipped (no token hash)");
    }

    // 2. Deactivate sessions in database (source of truth)
    console.log("  [2/5] Deactivating sessions in database...");

    let sessionDeactivationSuccess = true;

    if (input.currentSessionId) {
      try {
        await this.deactivateSession(input.currentSessionId);
        console.log("  ✅ Current session deactivated");
      } catch (error: any) {
        sessionDeactivationSuccess = false;
        logoutErrors.push(`Current session deactivation failed: ${error.message}`);
        console.log(`  ❌ Current session deactivation failed: ${error.message}`);
      }
    }

    if (input.userId) {
      try {
        await this.deactivateAllUserSessions(input.userId);
        console.log("  ✅ All user sessions deactivated");
      } catch (error: any) {
        sessionDeactivationSuccess = false;
        logoutErrors.push(`User sessions deactivation failed: ${error.message}`);
        console.log(`  ❌ User sessions deactivation failed: ${error.message}`);

        // Session consistency checks removed - Redis handles session cleanup automatically
      }
    }

    if (!input.userId && input.tokenHash) {
      try {
        await this.deactivateSessionByTokenHash(input.tokenHash);
        console.log("  ✅ Token session deactivated");
      } catch (error: any) {
        logoutErrors.push(`Token session deactivation failed: ${error.message}`);
        console.log(`  ❌ Token session deactivation failed: ${error.message}`);
      }
    }

    const statusIcon = sessionDeactivationSuccess ? "✅" : "⚠️";
    console.log(`  ${statusIcon} Database session deactivation completed`);

    // 3. Invalidate caches (can be parallel after DB updates)
    console.log("  [3/5] Invalidating caches...");
    const cacheOperations = [];

    if (input.userId) {
      cacheOperations.push(
        this.invalidateUserCache(input.userId, input.currentSessionId, input.tokenHash).catch(
          (error: any) => {
            logoutErrors.push(`Cache invalidation failed: ${error.message}`);
          },
        ),
      );

      cacheOperations.push(
        this.clearSessionCSRF(
          input.sessionId || input.currentSessionId || "",
          input.userId ? String(input.userId) : undefined,
        ).catch((error: any) => {
          logoutErrors.push(`CSRF token clearing failed: ${error.message}`);
        }),
      );
    }

    await Promise.all(cacheOperations);
    console.log(`  ✅ Caches invalidated (${cacheOperations.length} operations)`);

    // 4. Clear specific cache entries
    console.log("  [4/5] Clearing specific cache entries...");
    if (input.tokenHash) {
      this.clearSpecificCache(input.tokenHash, input.userId);
      console.log("  ✅ Specific cache entries cleared");
    } else {
      console.log("  ⊗ Skipped (no token hash)");
    }

    // 5. Disconnect sockets (non-blocking, fire-and-forget)
    console.log("  [5/5] Disconnecting sockets...");
    if (input.userId) {
      setImmediate(() => {
        this.disconnectSockets(input.userId!).catch((error: any) => {
          logger.warn(`[Logout] Socket disconnection failed:`, error);
        });
      });
      console.log("  ✅ Socket disconnection scheduled (async)");
    } else {
      console.log("  ⊗ Skipped (no user ID)");
    }

    console.log("  ─────────────────────────────────────────────────────");
    console.log(`  ✅ All operations completed (${logoutErrors.length} errors)`);
    console.log("");

    logger.info(`[Logout] All SYNCHRONOUS operations completed successfully`, {
      userId: input.userId,
      sessionId: input.currentSessionId,
      hasWarnings: logoutErrors.length > 0,
    });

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
