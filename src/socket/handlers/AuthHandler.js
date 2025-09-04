import { verifyAccessToken } from "../../utils/jwt-optimized.js";
import { User } from "../../models/index.js";
import { SessionService } from "../../services/sessionService.js";
import {
  authRecoveryManager,
  authErrorReporter,
} from "../../utils/auth-recovery.js";
import {
  AuthenticationError,
  AUTH_ERROR_CATEGORIES,
} from "../../utils/auth-fallback.js";
import logger from "../../config/logger.js";

/**
 * Authentication Handler for Socket.IO connections
 * Handles JWT verification, handshake logic, and authentication error handling
 */
export class AuthHandler {
  constructor(options = {}) {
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
   * Create Socket.IO authentication middleware
   */
  createAuthMiddleware() {
    return async (socket, next) => {
      const startTime = Date.now();
      const socketId = socket.id;
      const clientAddress = socket.handshake.address;
      const userAgent = socket.handshake.headers["user-agent"];

      try {
        this.logDebug(`Starting authentication for socket ${socketId}`, {
          address: clientAddress,
          userAgent: userAgent?.substring(0, 100) + "...",
          origin: socket.handshake.headers.origin,
          referer: socket.handshake.headers.referer,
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
            logger.debug(
              `Connection attempt without token from login page (${clientAddress})`,
              {
                userAgent,
                referer,
                handshakeAuth: socket.handshake.auth,
                hasCookies: !!socket.handshake.headers.cookie,
              }
            );
          } else {
            // Use warn level for unexpected unauthenticated connections
            logger.warn(
              `Connection attempt without token from ${clientAddress}`,
              {
                userAgent,
                referer,
                handshakeAuth: socket.handshake.auth,
                hasCookies: !!socket.handshake.headers.cookie,
              }
            );
          }

          const err = new Error("AUTH_REQUIRED");
          err.data = this.createErrorResponse(
            "AUTH_REQUIRED",
            "Authentication token required"
          ).error;
          return next(err);
        }

        this.logDebug(`Verifying token for socket ${socketId}`, {
          tokenLength: token.length,
          hasJwtStructure: token.split(".").length === 3,
        });

        // Verify token and get user
        const { decoded, user } = await this.verifyTokenAndUser(
          token,
          socketId,
          clientAddress,
          userAgent
        );

        // Validate user status
        if (user.status !== "active") {
          this.logError(`User inactive for socket ${socketId}`, {
            userId: user.id,
            username: user.username,
            currentStatus: user.status,
          });

          logger.warn(
            `Inactive user connection attempt from ${clientAddress}`,
            {
              userId: user.id,
              username: user.username,
              status: user.status,
            }
          );

          const err = new Error("USER_INACTIVE");
          err.data = this.createErrorResponse(
            "USER_INACTIVE",
            "User account is inactive"
          ).error;
          return next(err);
        }

        // Check connection attempts
        if (!this.checkConnectionAttempts(user.id)) {
          this.logError(`Too many connection attempts for socket ${socketId}`, {
            userId: user.id,
            username: user.username,
          });

          logger.warn(
            `User ${user.username} blocked due to excessive connection attempts`
          );
          const err = new Error("TOO_MANY_ATTEMPTS");
          err.data = this.createErrorResponse(
            "TOO_MANY_ATTEMPTS",
            "Too many connection attempts. Please try again later."
          ).error;
          return next(err);
        }

        // Attach user data to socket
        socket.userId = user.id;
        socket.user = {
          id: user.id,
          username: user.username,
          name: user.name,
          role: user.role,
          kdkanwil: user.kdkanwil,
          kdkppn: user.kdkppn,
          status: user.status,
        };

        const authDuration = Date.now() - startTime;
        this.logDebug(`Authentication successful for socket ${socketId}`, {
          userId: user.id,
          username: user.username,
          role: user.role,
          authDurationMs: authDuration,
        });

        logger.info(
          `Authentication successful for ${user.username} (${socketId})`,
          {
            socketId,
            userId: user.id,
            role: user.role,
            authDuration,
          }
        );

        next();
      } catch (error) {
        const authDuration = Date.now() - startTime;
        this.logError(
          `Unexpected authentication error for socket ${socketId}`,
          {
            error: error.message,
            errorType: error.constructor.name,
            authDurationMs: authDuration,
          }
        );

        // Report the error for analytics and monitoring
        authErrorReporter.reportError(error, {
          path: "/socket.io",
          method: "SOCKET_CONNECTION",
          userAgent,
          ip: clientAddress,
          sessionId: socketId,
        });

        logger.error(
          `Socket authentication error for ${socketId}: ${error.message}`,
          {
            error: error.stack,
            socketId,
            clientAddress,
            authDuration,
            errorReported: true,
          }
        );

        const err = new Error("AUTH_ERROR");
        err.data = this.createErrorResponse(
          "AUTH_ERROR",
          "Authentication failed"
        ).error;
        return next(err);
      }
    };
  }

  /**
   * Setup handshake handler for a socket
   */
  setupHandshakeHandler(socket, connectionManager, rateLimiter) {
    const { user } = socket;

    // Set up handshake timeout
    const handshakeTimeout = setTimeout(() => {
      if (this.handshakeTimeouts.has(socket.id)) {
        logger.warn(
          `Handshake timeout for user ${user.username} (${socket.id})`
        );
        socket.emit(
          "error",
          this.createErrorResponse("HANDSHAKE_TIMEOUT", "Handshake timeout")
        );
        socket.disconnect(true);
      }
    }, this.options.handshakeTimeout);

    this.handshakeTimeouts.set(socket.id, handshakeTimeout);

    // Enhanced handshake handler
    socket.on("handshake:request", (data) => {
      try {
        this.logDebug(
          `Handshake request from ${user.username} (${socket.id})`,
          data
        );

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
              "Rate limit exceeded for handshake requests"
            )
          );
          return;
        }

        // Validate input
        const validation = this.validateInput(data || {});
        if (!validation.isValid) {
          this.logError(`Invalid input for ${socket.id}`, validation.error);
          socket.emit(
            "handshake:response",
            this.createErrorResponse("INVALID_INPUT", validation.error)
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

        if (
          socket.userId &&
          socket.user &&
          connectionManager.hasSocket(socket.id)
        ) {
          const successResponse = this.createSuccessResponse(
            {
              serverId: socket.id,
              userId: user.id,
              username: user.username,
              serverTime: new Date().toISOString(),
            },
            "Socket ready for messaging"
          );

          this.logDebug(
            `Handshake successful for ${user.username} (${socket.id})`,
            successResponse
          );
          socket.emit("handshake:response", successResponse);

          logger.info(`Handshake successful for ${user.username}`);
        } else {
          const errorResponse = this.createErrorResponse(
            "SOCKET_NOT_READY",
            "Socket not properly authenticated"
          );
          this.logError(`Socket not ready for ${socket.id}`, authState);
          socket.emit("handshake:response", errorResponse);
        }
      } catch (error) {
        this.logError(
          `Handshake error for ${user.username} (${socket.id})`,
          error.message
        );
        logger.error(`Handshake error for ${user.username}: ${error.message}`);
        socket.emit(
          "handshake:response",
          this.createErrorResponse("HANDSHAKE_ERROR", "Handshake failed")
        );
      }
    });
  }

  /**
   * Extract authentication token from socket handshake
   */
  extractToken(socket) {
    // Try auth object first
    let token = socket.handshake.auth?.token;

    // If no token in auth object, try cookies
    if (!token) {
      const cookies = socket.handshake.headers.cookie;
      if (cookies) {
        this.logDebug(
          "No auth token provided, checking cookies for authentication"
        );

        // Parse cookies
        const cookieObj = {};
        cookies.split(";").forEach((cookie) => {
          const [name, value] = cookie.trim().split("=");
          if (name && value) {
            cookieObj[name] = decodeURIComponent(value);
          }
        });

        // Try multiple possible cookie names for the auth token
        const possibleTokenNames = [
          "authState",
          "accessToken",
          "access_token",
          "authToken",
          "auth_token",
          "token",
        ];

        for (const tokenName of possibleTokenNames) {
          if (cookieObj[tokenName]) {
            token = cookieObj[tokenName];
            this.logDebug(
              `Found authentication token in cookie '${tokenName}'`,
              {
                tokenLength: token.length,
              }
            );
            break;
          }
        }

        if (!token) {
          this.logDebug("Cookie analysis", {
            availableCookies: Object.keys(cookieObj),
            searchedFor: possibleTokenNames,
            cookieCount: Object.keys(cookieObj).length,
          });
        }
      }
    }

    return token;
  }

  /**
   * Verify token and get user with recovery fallback
   */
  async verifyTokenAndUser(token, socketId, clientAddress, userAgent) {
    let decoded, user;

    try {
      this.logDebug("Attempting JWT verification...");
      const { payload } = await verifyAccessToken(token);
      decoded = payload;

      this.logDebug("JWT verification successful", {
        userId: decoded.userId,
        username: decoded.username,
        role: decoded.role,
        iat: decoded.iat
          ? new Date(decoded.iat * 1000).toISOString()
          : "not set",
        exp: decoded.exp
          ? new Date(decoded.exp * 1000).toISOString()
          : "not set",
      });

      // Validate active session for this token
      const session = await SessionService.getSessionByToken(token);
      if (!session) {
        throw new Error("Session not found or inactive");
      }

      // Prefer user from session include, fallback to DB
      user = session.user || (await User.findByPk(decoded.userId));

      if (user) {
        this.logDebug("User resolved for token", {
          id: user.id,
          username: user.username,
          name: user.name,
          role: user.role,
          status: user.status,
        });
      } else {
        this.logError(
          `User not found in database for userId: ${decoded.userId}`
        );
      }
    } catch (tokenError) {
      this.logError("Token verification failed", {
        error: tokenError.message,
        errorType: tokenError.constructor.name,
        tokenLength: token.length,
        tokenStructure:
          token.split(".").length === 3
            ? "valid JWT structure"
            : "invalid JWT structure",
      });

      // Attempt authentication recovery
      try {
        this.logDebug("Attempting authentication recovery");

        // Create authentication error for recovery
        const authError = new AuthenticationError(
          tokenError.message,
          AUTH_ERROR_CATEGORIES.TOKEN_ISSUES,
          tokenError.name === "TokenExpiredError"
            ? "EXPIRED"
            : "INVALID_SIGNATURE",
          true
        );

        // Create request-like object for recovery
        const recoveryRequest = {
          headers: socket.handshake.headers,
          cookies: socket.handshake.auth.cookies || {},
          query: socket.handshake.query,
          path: "/socket.io",
          method: "GET",
          ip: clientAddress,
        };

        // Attempt recovery with fallback mechanisms
        const recoveryResult = await authRecoveryManager.recoverAuthentication(
          recoveryRequest,
          authError,
          {
            allowGuest: false, // Sockets typically need authenticated users
            allowAnonymous: false,
            socketConnection: true,
          }
        );

        if (recoveryResult.success) {
          this.logDebug("Authentication recovery successful", {
            strategy: recoveryResult.strategy,
            userId: recoveryResult.user.id,
            source: recoveryResult.source,
          });

          // If recovery provided new tokens, update the socket auth
          if (recoveryResult.tokens) {
            socket.handshake.auth.token = recoveryResult.tokens.accessToken;
          }

          // Continue with recovered user and validate session
          decoded = recoveryResult.user;
          const session = await SessionService.getSessionByToken(token);
          if (!session) {
            throw new Error("Session not found or inactive");
          }
          user = session.user || (await User.findByPk(recoveryResult.user.id));

          if (!user) {
            throw new Error("Recovered user not found in database");
          }
        } else {
          throw new Error(`Recovery failed: ${recoveryResult.reason}`);
        }
      } catch (recoveryError) {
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

        logger.warn(
          `Invalid token from ${clientAddress}: ${tokenError.message}`,
          {
            userAgent,
            tokenError: tokenError.message,
            tokenLength: token.length,
            recoveryAttempted: true,
            recoveryFailed: recoveryError.message,
          }
        );

        const err = new Error("INVALID_TOKEN");
        err.data = this.createErrorResponse(
          "INVALID_TOKEN",
          "Invalid authentication token"
        ).error;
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

      const err = new Error("USER_NOT_FOUND");
      err.data = this.createErrorResponse(
        "USER_NOT_FOUND",
        "User not found"
      ).error;
      throw err;
    }

    return { decoded, user };
  }

  /**
   * Check connection attempts and implement blocking
   */
  checkConnectionAttempts(userId) {
    const now = Date.now();

    if (!this.connectionAttempts.has(userId)) {
      this.connectionAttempts.set(userId, {
        count: 1,
        lastAttempt: now,
        blocked: false,
      });
      return true;
    }

    const attempts = this.connectionAttempts.get(userId);

    // Check if user is currently blocked
    if (
      attempts.blocked &&
      now - attempts.lastAttempt < this.options.connectionBlockDuration
    ) {
      return false;
    }

    // Reset if block duration has passed
    if (
      attempts.blocked &&
      now - attempts.lastAttempt >= this.options.connectionBlockDuration
    ) {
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
        logger.warn(
          `User ${userId} blocked due to excessive connection attempts`
        );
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
  cleanupSocketAuth(socketId) {
    try {
      // Clean up handshake timeout
      if (this.handshakeTimeouts.has(socketId)) {
        clearTimeout(this.handshakeTimeouts.get(socketId));
        this.handshakeTimeouts.delete(socketId);
      }

      this.logDebug(`Cleaned up auth data for socket ${socketId}`);
    } catch (error) {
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
        if (
          now - attempts.lastAttempt >
          this.options.connectionBlockDuration * 2
        ) {
          this.connectionAttempts.delete(userId);
          cleanedCount++;
        }
      }

      // Clean up stale handshake timeouts
      for (const [socketId, timeoutId] of this.handshakeTimeouts.entries()) {
        // This would need to be coordinated with ConnectionManager
        // For now, just clean up very old timeouts
        clearTimeout(timeoutId);
        this.handshakeTimeouts.delete(socketId);
        cleanedCount++;
      }

      if (cleanedCount > 0) {
        this.logDebug(
          `Periodic auth cleanup removed ${cleanedCount} stale entries`
        );
      }
    } catch (error) {
      logger.error("Error during periodic auth cleanup:", error);
    }
  }

  /**
   * Graceful shutdown
   */
  shutdown() {
    try {
      logger.info("Shutting down auth handler...");

      // Clear all timeouts
      for (const [socketId, timeoutId] of this.handshakeTimeouts.entries()) {
        clearTimeout(timeoutId);
      }

      // Clear all maps
      this.connectionAttempts.clear();
      this.handshakeTimeouts.clear();

      logger.info("Auth handler shutdown completed");
    } catch (error) {
      logger.error(`Error during auth handler shutdown: ${error.message}`);
    }
  }

  /**
   * Utility methods
   */
  createErrorResponse(code, message, details = null) {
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

  createSuccessResponse(data = null, message = null) {
    return {
      success: true,
      data,
      message,
      timestamp: new Date().toISOString(),
    };
  }

  validateInput(data, requiredFields = []) {
    if (!data || typeof data !== "object") {
      return { isValid: false, error: "Invalid data format" };
    }

    for (const field of requiredFields) {
      if (data[field] === undefined || data[field] === null) {
        return { isValid: false, error: `Missing required field: ${field}` };
      }
    }

    return { isValid: true };
  }

  logDebug(message, data = {}) {
    if (this.options.debugMode) {
      console.log(`🔐 [AUTH-HANDLER] ${message}`, data);
    }
  }

  logError(message, data = {}) {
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
      blockedUsers: Array.from(this.connectionAttempts.values()).filter(
        (a) => a.blocked
      ).length,
      activeHandshakes: this.handshakeTimeouts.size,
      timestamp: new Date().toISOString(),
    };
  }
}

// Export default instance
export const authHandler = new AuthHandler({ debugMode: true });
