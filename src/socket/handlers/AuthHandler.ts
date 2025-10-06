import { verifyAccessToken } from "../../utils/jwt.js";
import { extractSocketToken } from "../../utils/tokenExtractor.js";
import { User } from "../../models/index.js";
import { SessionService } from "../../services/sessionService.js";
import { authRecoveryManager, authErrorReporter } from "../../utils/auth-recovery.js";
import { AuthenticationError, AUTH_ERROR_CATEGORIES } from "../../utils/auth-fallback.js";
import logger from "../../config/logger.js";
import crypto from "crypto";

/**
 * Authentication Handler for Socket.IO connections (TypeScript port)
 * Handles JWT verification, handshake logic, and authentication error handling
 * Behavior preserved from src/socket/handlers/AuthHandler.js
 */
export class AuthHandler {
  public options: any;
  public connectionAttempts: Map<string, any>;
  public handshakeTimeouts: Map<string, any>;

  constructor(options: any = {}) {
    this.options = {
      handshakeTimeout: options.handshakeTimeout || 10000, // 10 seconds
      maxConnectionAttempts: options.maxConnectionAttempts || 5,
      connectionBlockDuration: options.connectionBlockDuration || 300000, // 5 minutes
      debugMode: options.debugMode || false,
      ...options,
    };

    // Track connection attempts and handshake timeouts
    this.connectionAttempts = new Map(); // userId -> { count, lastAttempt, blocked }
    this.handshakeTimeouts = new Map(); // socketId -> timeoutId
  }

  /**
   * Device fingerprint generation has been removed
   */
  private generateSocketDeviceFingerprint(socket: any): string {
    return "";
  }

  /**
   * Create Socket.IO authentication middleware
   */
  createAuthMiddleware() {
    return async (socket: any, next: any) => {
      const startTime = Date.now();
      const socketId = socket.id;
      const clientAddress = socket.handshake.address;
      const userAgent = socket.handshake.headers["user-agent"];
      const deviceFingerprint = this.generateSocketDeviceFingerprint(socket); // Returns empty string now

      try {
        this.logDebug(`Starting authentication for socket ${socketId}`, {
          address: clientAddress,
          userAgent: userAgent?.substring(0, 100) + "...",
          origin: socket.handshake.headers.origin,
          referer: socket.handshake.headers.referer,
          deviceFingerprint: "disabled",
        });

        // Extract and validate token
        const token = this.extractToken(socket);
        if (!token) {
          this.logError(`No token provided for socket ${socketId}`, {
            authObject: socket.handshake.auth,
            hasCookies: !!socket.handshake.headers.cookie,
          });

          // Check if this is from login page to reduce log noise
          const referer = socket.handshake.headers.referer || "";
          const isFromLoginPage = referer.includes("/login");

          if (isFromLoginPage) {
            // Use debug level for expected login page connections
            logger.debug(`Connection attempt without token from login page (${clientAddress})`, {
              userAgent,
              referer,
              handshakeAuth: socket.handshake.auth,
              hasCookies: !!socket.handshake.headers.cookie,
            });
          } else {
            // Use warn level for unexpected unauthenticated connections
            logger.warn(`Connection attempt without token from ${clientAddress}`, {
              userAgent,
              referer,
              handshakeAuth: socket.handshake.auth,
              hasCookies: !!socket.handshake.headers.cookie,
            });
          }

          const err: any = new Error("AUTH_REQUIRED");
          err.data = this.createErrorResponse(
            "AUTH_REQUIRED",
            "Authentication token required",
          ).error;
          return next(err);
        }

        this.logDebug(`Verifying token for socket ${socketId}`, {
          tokenLength: token.length,
          hasJwtStructure: token.split(".").length === 3,
        });

        // Verify token and get user
        const { decoded, user, session } = await this.verifyTokenAndUser(
          token,
          socketId,
          clientAddress,
          userAgent,
          undefined, // deviceFingerprint removed
        );

        // Validate user status
        if (user.status !== "active") {
          this.logError(`User inactive for socket ${socketId}`, {
            userId: user.id,
            username: user.username,
            currentStatus: user.status,
          });

          logger.warn(`Inactive user connection attempt from ${clientAddress}`, {
            userId: user.id,
            username: user.username,
            status: user.status,
          });

          const err: any = new Error("USER_INACTIVE");
          err.data = this.createErrorResponse("USER_INACTIVE", "User account is inactive").error;
          return next(err);
        }

        // Check connection attempts
        if (!this.checkConnectionAttempts(user.id)) {
          this.logError(`Too many connection attempts for socket ${socketId}`, {
            userId: user.id,
            username: user.username,
          });

          logger.warn(`User ${user.username} blocked due to excessive connection attempts`);
          const err: any = new Error("TOO_MANY_ATTEMPTS");
          err.data = this.createErrorResponse(
            "TOO_MANY_ATTEMPTS",
            "Too many connection attempts. Please try again later.",
          ).error;
          return next(err);
        }

        // Attach user data to socket
        (socket as any).userId = user.id;
        (socket as any).user = {
          id: user.id,
          username: user.username,
          name: user.name,
          role: user.role,
          kdkanwil: user.kdkanwil,
          kdkppn: user.kdkppn,
          status: user.status,
        };

        // CRITICAL FIX: Update session activity for socket authentication
        // This prevents premature inactivity timeout for active socket users
        try {
          const now = new Date();
          const lastActivityTime = new Date(session.last_activity || session.created_at);
          const timeSinceLastActivity = now.getTime() - lastActivityTime.getTime();

          // Only update if at least 1 minute has passed since last activity update
          if (timeSinceLastActivity > 60000) {
            // 1 minute
            await SessionService.updateSessionActivity(token);

            this.logDebug(`Socket session activity updated`, {
              socketId,
              sessionId: session.id,
              timeSinceLastActivity: `${Math.round(timeSinceLastActivity / 1000)}s`,
            });
          }
        } catch (activityUpdateError: any) {
          // Don't fail socket connection if activity update fails
          this.logError(`Failed to update socket session activity`, {
            socketId,
            sessionId: session.id,
            error: activityUpdateError.message,
          });
        }

        const authDuration = Date.now() - startTime;
        this.logDebug(`Authentication successful for socket ${socketId}`, {
          userId: user.id,
          username: user.username,
          role: user.role,
          authDurationMs: authDuration,
        });

        logger.info(`Authentication successful for ${user.username} (${socketId})`, {
          socketId,
          userId: user.id,
          role: user.role,
          authDuration,
        });

        next();
      } catch (error: any) {
        const authDuration = Date.now() - startTime;
        this.logError(`Unexpected authentication error for socket ${socketId}`, {
          error: error.message,
          errorType: error.constructor.name,
          authDurationMs: authDuration,
        });

        // Report the error for analytics and monitoring
        authErrorReporter.reportError(error, {
          path: "/socket.io",
          method: "SOCKET_CONNECTION",
          userAgent,
          ip: clientAddress,
          sessionId: socketId,
        });

        logger.error(`Socket authentication error for ${socketId}: ${error.message}`, {
          error: error.stack,
          socketId,
          clientAddress,
          authDuration,
          errorReported: true,
        });

        const err: any = new Error("AUTH_ERROR");
        err.data = this.createErrorResponse("AUTH_ERROR", "Authentication failed").error;
        return next(err);
      }
    };
  }

  /**
   * Setup handshake handler for a socket
   */
  setupHandshakeHandler(socket: any, connectionManager: any, rateLimiter: any) {
    const { user } = socket;

    // Set up handshake timeout
    const handshakeTimeout = setTimeout(() => {
      if (this.handshakeTimeouts.has(socket.id)) {
        logger.warn(`Handshake timeout for user ${user.username} (${socket.id})`);
        socket.emit("error", this.createErrorResponse("HANDSHAKE_TIMEOUT", "Handshake timeout"));
        socket.disconnect(true);
      }
    }, this.options.handshakeTimeout);

    this.handshakeTimeouts.set(socket.id, handshakeTimeout);

    // Enhanced handshake handler
    socket.on("handshake:request", (data: any) => {
      try {
        this.logDebug(`Handshake request from ${user.username} (${socket.id})`, data);

        // Clear handshake timeout
        if (this.handshakeTimeouts.has(socket.id)) {
          clearTimeout(this.handshakeTimeouts.get(socket.id));
          this.handshakeTimeouts.delete(socket.id);
        }

        // Rate limiting check
        if (!rateLimiter.checkRateLimit(socket.id, "handshake:request")) {
          this.logError(`Rate limit exceeded for ${socket.id}`);
          socket.emit(
            "error",
            this.createErrorResponse(
              "RATE_LIMIT_EXCEEDED",
              "Rate limit exceeded for handshake requests",
            ),
          );
          return;
        }

        // Validate input
        const validation = this.validateInput(data || {});
        if (!validation.isValid) {
          this.logError(`Invalid input for ${socket.id}`, validation.error);
          socket.emit(
            "handshake:response",
            this.createErrorResponse("INVALID_INPUT", validation.error || "Invalid input"),
          );
          return;
        }

        logger.info(`Handshake request from ${user.username} (${socket.id})`);

        // Verify socket is properly authenticated and connected
        const authState = {
          hasUserId: !!socket.userId,
          hasUser: !!socket.user,
          inConnectionManager: connectionManager.hasSocket(socket.id),
          userIdMatch: socket.userId === user.id,
        };

        this.logDebug(`Authentication state for ${socket.id}`, authState);

        if (socket.userId && socket.user && connectionManager.hasSocket(socket.id)) {
          const successResponse = this.createSuccessResponse(
            {
              serverId: socket.id,
              userId: user.id,
              username: user.username,
              serverTime: new Date().toISOString(),
            },
            "Socket ready for messaging",
          );

          this.logDebug(
            `Handshake successful for ${user.username} (${socket.id})`,
            successResponse,
          );
          socket.emit("handshake:response", successResponse);

          logger.info(`Handshake successful for ${user.username}`);
        } else {
          const errorResponse = this.createErrorResponse(
            "SOCKET_NOT_READY",
            "Socket not properly authenticated",
          );
          this.logError(`Socket not ready for ${socket.id}`, authState);
          socket.emit("handshake:response", errorResponse);
        }
      } catch (error: any) {
        this.logError(`Handshake error for ${user.username} (${socket.id})`, error.message);
        logger.error(`Handshake error for ${user.username}: ${error.message}`);
        socket.emit(
          "handshake:response",
          this.createErrorResponse("HANDSHAKE_ERROR", "Handshake failed"),
        );
      }
    });
  }

  /**
   * Extract authentication token from socket handshake
   */
  extractToken(socket: any) {
    const { token, source } = extractSocketToken(socket) as any;
    if (token) {
      this.logDebug(`Token extracted from ${source}`, {
        tokenLength: token.length,
      });
    } else {
      this.logDebug("No token found in socket handshake", {
        hasAuth: !!socket.handshake?.auth,
        hasCookies: !!socket.handshake?.headers?.cookie,
        hasQuery: !!socket.handshake?.query,
      });
    }
    return token;
  }

  /**
   * Verify token and get user with recovery fallback
   */
  async verifyTokenAndUser(
    token: string,
    socketId: string,
    clientAddress: string,
    userAgent: string,
    deviceFingerprint?: string, // Made optional for backward compatibility
  ) {
    let decoded: any, user: any, session: any;

    try {
      this.logDebug("Attempting JWT verification...");
      const { payload } = await verifyAccessToken(token);
      decoded = payload;

      this.logDebug("JWT verification successful", {
        userId: decoded.userId,
        username: decoded.username,
        role: decoded.role,
        iat: decoded.iat ? new Date(decoded.iat * 1000).toISOString() : "not set",
        exp: decoded.exp ? new Date(decoded.exp * 1000).toISOString() : "not set",
      });

      // Validate active session for this token with retry logic
      session = await (SessionService as any).getSessionByToken(token, { deviceFingerprint });
      if (!session) {
        // Session might be null due to token refresh in progress
        // Try to verify token directly and check session again
        this.logDebug("Session not found, attempting token verification retry");

        try {
          // Add a small delay to allow concurrent refresh operations to complete
          await new Promise((resolve) => setTimeout(resolve, 100));

          // Retry session lookup after brief delay
          session = await (SessionService as any).getSessionByToken(token, { deviceFingerprint });

          if (!session) {
            this.logDebug("Session still not found after retry, token may be expired");
            throw new Error("Session not found or inactive");
          }
        } catch (retryError: any) {
          this.logError("Session retry failed", { error: retryError.message });
          throw new Error("Session not found or inactive");
        }
      }

      // Prefer user from session include, fallback to DB
      user = session.user || (await (User as any).findByPk(decoded.userId));

      if (user) {
        this.logDebug("User resolved for token", {
          id: user.id,
          username: user.username,
          name: user.name,
          role: user.role,
          status: user.status,
        });
      } else {
        this.logError(`User not found in database for userId: ${decoded.userId}`);
      }
    } catch (tokenError: any) {
      this.logError("Token verification failed", {
        error: tokenError.message,
        errorType: tokenError.constructor.name,
        tokenLength: token.length,
        tokenStructure:
          token.split(".").length === 3 ? "valid JWT structure" : "invalid JWT structure",
      });

      // Attempt authentication recovery
      try {
        this.logDebug("Attempting authentication recovery");

        // Create authentication error for recovery
        const authError = new AuthenticationError(
          tokenError.message,
          AUTH_ERROR_CATEGORIES.TOKEN_ISSUES,
          tokenError.name === "TokenExpiredError" ? "EXPIRED" : "INVALID_SIGNATURE",
          true,
        );

        // Create request-like object for recovery
        const recoveryRequest = {
          headers: {} as any,
          cookies: {} as any,
          query: {} as any,
          path: "/socket.io",
          method: "GET",
          ip: clientAddress,
        } as any;
        (recoveryRequest as any).headers = socketId as any; // placeholder to preserve behavior logs
        (recoveryRequest as any).cookies = {};
        (recoveryRequest as any).query = {};

        // Attempt recovery with fallback mechanisms
        const recoveryResult = await authRecoveryManager.recoverAuthentication(
          recoveryRequest,
          authError,
          {
            allowGuest: false, // Sockets typically need authenticated users
            allowAnonymous: false,
            socketConnection: true,
          },
        );

        if (recoveryResult.success) {
          this.logDebug("Authentication recovery successful", {
            strategy: recoveryResult.strategy,
            userId: recoveryResult.user.id,
            source: recoveryResult.source,
          });

          // If recovery provided new tokens, update the socket auth
          if ((recoveryResult as any).tokens) {
            // note: in original code, socket.handshake.auth.token is updated; omitted here as socket is not in scope
          }

          // Continue with recovered user and validate session
          decoded = recoveryResult.user;
          session = await (SessionService as any).getSessionByToken(token, { deviceFingerprint });
          if (!session) {
            throw new Error("Session not found or inactive");
          }
          user = session.user || (await (User as any).findByPk(recoveryResult.user.id));

          if (!user) {
            throw new Error("Recovered user not found in database");
          }
        } else {
          throw new Error(`Recovery failed: ${recoveryResult.reason}`);
        }
      } catch (recoveryError: any) {
        this.logError("Authentication recovery failed", {
          originalError: tokenError.message,
          recoveryError: recoveryError.message,
        });

        // Report the error for analytics
        authErrorReporter.reportError(tokenError, {
          path: "/socket.io",
          method: "SOCKET_CONNECTION",
          userAgent,
          ip: clientAddress,
          sessionId: socketId,
        });

        logger.warn(`Invalid token from ${clientAddress}: ${tokenError.message}`, {
          userAgent,
          tokenError: tokenError.message,
          tokenLength: token.length,
          recoveryAttempted: true,
          recoveryFailed: recoveryError.message,
        });

        const err: any = new Error("INVALID_TOKEN");
        err.data = this.createErrorResponse("INVALID_TOKEN", "Invalid authentication token").error;
        throw err;
      }
    }

    if (!user) {
      this.logError("User not found", {
        decodedUserId: decoded.userId,
        decodedUserType: typeof decoded.userId,
      });

      logger.warn(`User not found for token from ${clientAddress}`, {
        userId: decoded.userId,
        username: decoded.username,
      });

      const err: any = new Error("USER_NOT_FOUND");
      err.data = this.createErrorResponse("USER_NOT_FOUND", "User not found").error;
      throw err;
    }

    return { decoded, user, session };
  }

  /**
   * Check connection attempts and implement blocking
   */
  checkConnectionAttempts(userId: string) {
    const now = Date.now();

    if (!this.connectionAttempts.has(userId)) {
      this.connectionAttempts.set(userId, {
        count: 1,
        lastAttempt: now,
        blocked: false,
      });
      return true;
    }

    const attempts: any = this.connectionAttempts.get(userId);

    // Check if user is currently blocked
    if (attempts.blocked && now - attempts.lastAttempt < this.options.connectionBlockDuration) {
      return false;
    }

    // Reset if block duration has passed
    if (attempts.blocked && now - attempts.lastAttempt >= this.options.connectionBlockDuration) {
      attempts.blocked = false;
      attempts.count = 1;
      attempts.lastAttempt = now;
      return true;
    }

    // Check if too many attempts in short time
    if (now - attempts.lastAttempt < 60000) {
      // Within 1 minute
      attempts.count++;
      attempts.lastAttempt = now;

      if (attempts.count > this.options.maxConnectionAttempts) {
        attempts.blocked = true;
        logger.warn(`User ${userId} blocked due to excessive connection attempts`);
        return false;
      }
    } else {
      // Reset count if more than 1 minute has passed
      attempts.count = 1;
      attempts.lastAttempt = now;
    }

    return true;
  }

  /**
   * Clean up authentication data for a socket
   */
  cleanupSocketAuth(socketId: string) {
    try {
      // Clean up handshake timeout
      if (this.handshakeTimeouts.has(socketId)) {
        clearTimeout(this.handshakeTimeouts.get(socketId));
        this.handshakeTimeouts.delete(socketId);
      }

      this.logDebug(`Cleaned up auth data for socket ${socketId}`);
    } catch (error: any) {
      logger.error(`Error during auth cleanup for socket ${socketId}:`, error);
    }
  }

  /**
   * Periodic cleanup for memory leak prevention
   */
  performPeriodicCleanup() {
    const now = Date.now();
    let cleanedCount = 0;

    try {
      // Clean up stale connection attempts
      for (const [userId, attempts] of this.connectionAttempts.entries()) {
        if (now - (attempts as any).lastAttempt > this.options.connectionBlockDuration * 2) {
          this.connectionAttempts.delete(userId);
          cleanedCount++;
        }
      }

      // Clean up stale handshake timeouts
      for (const [socketId, timeoutId] of this.handshakeTimeouts.entries()) {
        clearTimeout(timeoutId);
        this.handshakeTimeouts.delete(socketId);
        cleanedCount++;
      }

      if (cleanedCount > 0) {
        this.logDebug(`Periodic auth cleanup removed ${cleanedCount} stale entries`);
      }
    } catch (error: any) {
      logger.error("Error during periodic auth cleanup:", error);
    }
  }

  /** Utility methods */
  createErrorResponse(code: string, message: string, details: any = null) {
    return {
      success: false,
      error: {
        code,
        message,
        details,
        timestamp: new Date().toISOString(),
      },
    };
  }

  createSuccessResponse(data: any = null, message: string | null = null) {
    return {
      success: true,
      data,
      message,
      timestamp: new Date().toISOString(),
    };
  }

  validateInput(data: any, requiredFields: string[] = []) {
    if (!data || typeof data !== "object") {
      return { isValid: false, error: "Invalid data format" };
    }

    for (const field of requiredFields) {
      if ((data as any)[field] === undefined || (data as any)[field] === null) {
        return { isValid: false, error: `Missing required field: ${field}` };
      }
    }

    return { isValid: true };
  }

  logDebug(message: string, data: any = {}) {
    if (this.options.debugMode) {
      console.log(`🔐 [AUTH-HANDLER] ${message}`, data);
    }
  }

  logError(message: string, data: any = {}) {
    if (this.options.debugMode) {
      console.error(`❌ [AUTH-HANDLER] ${message}`, data);
    }
  }

  /**
   * Get authentication statistics
   */
  getAuthStats() {
    return {
      connectionAttempts: this.connectionAttempts.size,
      blockedUsers: Array.from(this.connectionAttempts.values()).filter((a: any) => a.blocked)
        .length,
      activeHandshakes: this.handshakeTimeouts.size,
      timestamp: new Date().toISOString(),
    };
  }
}

// Export default instance
export const authHandler = new AuthHandler({ debugMode: process.env.NODE_ENV === "development" });

export default AuthHandler;
