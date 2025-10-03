import { Server, Socket } from "socket.io";
import { verifyAccessToken } from "../../utils/jwt.js";
import { User } from "../../models/index.js";
import { SessionService } from "../../services/sessionService.js";
import logger from "../../config/logger.js";
import { ConnectionManager } from "./ConnectionManager.js";
import { SOCKET_EVENTS } from "../../shared/socket-events.js";

// Local minimal type definitions to avoid missing external type module
type UserInfo = {
  id: string;
  username: string;
  name: string;
  role: string;
  kanwil?: any;
  kppn?: any;
  status?: string;
  lastLoginAt?: string;
};

type AuthenticatedSocket = Socket & {
  user?: UserInfo;
  token?: string;
  handshake: any;
};

type SocketHandler = {
  setup: (io: Server, socket: Socket, user: UserInfo, connectionManager: ConnectionManager) => void;
  shutdown?: () => void;
};

type SocketConfig = {
  HANDSHAKE_TIMEOUT: number;
  CLEANUP_INTERVAL: number;
  MAX_CONNECTIONS_PER_USER: number;
  RATE_LIMIT_WINDOW: number;
  RATE_LIMIT_MAX_REQUESTS: number;
};

type ValidationResult = { isValid: boolean; error?: string };
type ErrorResponse = { success: false; error: { code: string; message: string; details?: any; timestamp: string } };
type SuccessResponse = { success: true; data: any; message: string | null; timestamp: string };
type DataUpdateFilter = { kanwil?: string; kppn?: string; role?: string };
type NotificationData = any;

/**
 * Socket.IO Core Server
 * Manages Socket.IO server initialization, authentication, and connection handling
 */
export class SocketCore {
  private io: Server | null = null;
  private connectionManager: ConnectionManager | null = null;
  private handlers: Map<string, SocketHandler> = new Map();
  private cleanupInterval: NodeJS.Timeout | null = null;
  private isShuttingDown: boolean = false;
  private config: SocketConfig;

  constructor() {
    this.config = {
      HANDSHAKE_TIMEOUT: parseInt(process.env.SOCKET_HANDSHAKE_TIMEOUT || "30000", 10),
      CLEANUP_INTERVAL: parseInt(process.env.SOCKET_CLEANUP_INTERVAL || "300000", 10), // 5 minutes
      MAX_CONNECTIONS_PER_USER: parseInt(process.env.MAX_CONNECTIONS_PER_USER || "5", 10),
      RATE_LIMIT_WINDOW: parseInt(process.env.SOCKET_RATE_LIMIT_WINDOW || "60000", 10), // 1 minute
      RATE_LIMIT_MAX_REQUESTS: parseInt(process.env.SOCKET_RATE_LIMIT_MAX || "100", 10),
    };
  }

  /**
   * Initialize Socket.IO server
   * @param server - HTTP server instance
   * @param corsOrigin - CORS origin configuration
   */
  initialize(server: any, corsOrigin: any): void {
    try {
      logger.info("Initializing Socket.IO server...");

      // Initialize Socket.IO server with configuration
      // Support being passed either a string/array or a full Express CORS options object
      let originOption: any;
      if (Array.isArray(corsOrigin) || typeof corsOrigin === "string") {
        originOption = corsOrigin;
      } else if (corsOrigin && typeof corsOrigin.origin !== "undefined") {
        originOption = typeof corsOrigin.origin === "function"
          ? ["http://localhost:3000", "http://localhost:3001"]
          : corsOrigin.origin;
      } else {
        originOption = ["http://localhost:3000", "http://localhost:3001"];
      }

      this.io = new Server(server, {
        cors: {
          origin: originOption,
          methods: ["GET", "POST"],
          credentials: true,
        },
        pingTimeout: 60000,
        pingInterval: 25000,
        transports: ["websocket", "polling"],
        allowEIO3: true,
      });

      // Initialize connection manager
      this.connectionManager = new ConnectionManager();

      // Setup authentication middleware
      this._setupAuthenticationMiddleware();

      // Setup connection handling
      this._setupConnectionHandling();

      // Setup error handling
      this._setupErrorHandling();

      // Initialize periodic cleanup
      this._initializeCleanup();

      logger.info("Socket.IO server initialized successfully");
    } catch (error) {
      logger.error(`Failed to initialize Socket.IO server: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * Register a socket handler
   * @param name - Handler name
   * @param handler - Handler instance
   */
  registerHandler(name: string, handler: SocketHandler): void {
    this.handlers.set(name, handler);
    logger.debug(`Registered socket handler: ${name}`);
  }

  /**
   * Get Socket.IO server instance
   * @returns Socket.IO server instance
   */
  getServer(): Server | null {
    return this.io;
  }

  /**
   * Get connection manager instance
   * @returns Connection manager instance
   */
  getConnectionManager(): ConnectionManager | null {
    return this.connectionManager;
  }

  /**
   * Setup authentication middleware
   * @private
   */
  private _setupAuthenticationMiddleware(): void {
    if (!this.io) {
      throw new Error("Socket.IO server not initialized");
    }
    this.io.use(async (socket: AuthenticatedSocket, next) => {
      const startTime = Date.now();

      try {
        // Enhanced connection logging
        logger.info(`[Socket Auth] Connection attempt`, {
          socketId: socket.id,
          address: socket.handshake.address,
          origin: socket.handshake.headers.origin,
          userAgent: socket.handshake.headers['user-agent']?.substring(0, 100),
          hasCookies: !!socket.handshake.headers.cookie,
          hasAuth: !!socket.handshake.auth?.token,
          transport: socket.conn.transport.name,
        });

        logger.debug(`Authentication attempt for socket ${socket.id}`);

        // Extract token from socket handshake
        const token = this._extractAuthToken(socket);
        if (!token) {
          this._reportAuthError(socket, next, "NO_TOKEN", "Authentication token not provided");
          return;
        }

        // CRITICAL FIX: Allow expired tokens if session is still valid
        // This prevents socket disconnection during token refresh window
        let payload: any;
        let isTokenExpired = false;

        try {
          const verification = await verifyAccessToken(token);
          payload = verification.payload;
        } catch (error: any) {
          // Check if error is specifically token expiration
          if (error.message?.includes('expired') || error.name === 'TokenExpiredError') {
            isTokenExpired = true;
            logger.info(`[Socket Auth] Token expired, checking session validity`, {
              socketId: socket.id
            });

            // Try to decode without verification to get userId for session check
            const jwt = await import('jsonwebtoken');
            try {
              payload = jwt.decode(token) as any;
            } catch (decodeError) {
              this._reportAuthError(socket, next, "INVALID_TOKEN", "Invalid authentication token");
              return;
            }
          } else {
            // Other JWT errors (invalid signature, malformed, etc.)
            this._reportAuthError(socket, next, "INVALID_TOKEN", "Invalid authentication token");
            return;
          }
        }

        if (!payload || !payload.userId) {
          this._reportAuthError(socket, next, "INVALID_TOKEN", "Invalid authentication token");
          return;
        }

        const deviceFingerprint = typeof payload?.fingerprint === "string" ? payload.fingerprint : undefined;

        // Check if session exists and is valid (use existing service)
        const session: any = await SessionService.getSessionByToken(token, {
          deviceFingerprint,
        });
        if (!session) {
          this._reportAuthError(socket, next, "SESSION_EXPIRED", "Session expired or invalid");
          return;
        }

        // Get user (prefer included session user)
        const user = session.user || (await User.findByPk(payload.userId));
        if (!user) {
          this._reportAuthError(socket, next, "USER_NOT_FOUND", "User not found");
          return;
        }

        // Check user status
        if (user.status !== "active") {
          this._reportAuthError(socket, next, "USER_INACTIVE", "User account is not active");
          return;
        }

        if (deviceFingerprint && session.device_fingerprint && session.device_fingerprint !== deviceFingerprint) {
          this._reportAuthError(socket, next, "FINGERPRINT_MISMATCH", "Device fingerprint mismatch");
          return;
        }

        // Attach user data to socket
        socket.user = {
          id: user.id,
          username: user.username,
          name: user.name,
          role: user.role,
          kanwil: user.kanwil,
          kppn: user.kppn,
          status: user.status,
        };
        socket.token = token;

        const authDuration = Date.now() - startTime;

        // Enhanced success logging
        logger.info(`[Socket Auth] Authentication successful`, {
          socketId: socket.id,
          userId: user.id,
          username: user.username,
          role: user.role,
          durationMs: authDuration,
          tokenExpired: isTokenExpired,
        });

        // CRITICAL: If token was expired but session is valid, notify client to refresh
        if (isTokenExpired) {
          logger.info(`[Socket Auth] Token expired but session valid, notifying client to refresh`, {
            socketId: socket.id,
            userId: user.id,
          });

          // Emit event after connection is established (in next tick)
          setImmediate(() => {
            socket.emit('auth:token-expired', {
              message: 'Access token expired, please refresh',
              shouldRefresh: true,
            });
          });
        }

        logger.debug(`Authentication successful for ${user.username} (${socket.id})`);
        next();
      } catch (error) {
        const authDuration = Date.now() - startTime;

        // Enhanced error logging
        logger.error(`[Socket Auth] Authentication failed`, {
          socketId: socket.id,
          error: (error as Error).message,
          errorType: (error as Error).constructor.name,
          durationMs: authDuration,
          address: socket.handshake.address,
          origin: socket.handshake.headers.origin,
        });

        logger.error(`Authentication error for socket ${socket.id}: ${(error as Error).message}`);
        this._reportAuthError(socket, next, "AUTH_ERROR", "Authentication failed");
      }
    });
  }

  /**
   * Report authentication error
   * @param socket - Socket instance
   * @param next - Next function
   * @param code - Error code
   * @param message - Error message
   * @private
   */
  private _reportAuthError(socket: AuthenticatedSocket, next: (err?: Error) => void, code: string, message: string): void {
    const error = new Error(message) as any;
    error.code = code;
    error.data = { code, message };

    socket.emit("auth:error", {
      success: false,
      error: { code, message },
      timestamp: new Date().toISOString(),
    });

    logger.warn(`Authentication failed for socket ${socket.id}: ${code} - ${message}`);
    next(error);
  }

  /**
   * Extract authentication token from socket handshake
   * @param socket - Socket instance
   * @returns Authentication token or null
   * @private
   */
  private _extractAuthToken(socket: AuthenticatedSocket): string | null {
    // Try to get token from auth object first
    if (socket.handshake.auth?.token) {
      return socket.handshake.auth.token;
    }

    // Try to get token from Authorization header (Bearer)
    const authz = socket.handshake.headers?.authorization || socket.handshake.headers?.Authorization;
    if (typeof authz === "string" && authz.toLowerCase().startsWith("bearer ")) {
      const bearer = authz.slice(7).trim();
      if (bearer) return bearer;
    }

    // Try to get token from cookies
    const cookies = socket.handshake.headers.cookie;
    if (cookies) {
      const tokenCookieNames = ["accessToken", "access_token", "token", "authToken", "auth_token"];

      for (const cookieName of tokenCookieNames) {
        const match = cookies.match(new RegExp(`${cookieName}=([^;]+)`));
        if (match) {
          return decodeURIComponent(match[1]);
        }
      }
    }

    // Explicitly ignore query-string tokens for security hardening
    if (socket.handshake.query?.token) {
      logger.warn("[SocketAuth] Token supplied via query string is not allowed; ignoring.");
    }

    return null;
  }

  /**
   * Setup connection handling
   * @private
   */
  private _setupConnectionHandling(): void {
    if (!this.io || !this.connectionManager) {
      throw new Error("Socket.IO server or connection manager not initialized");
    }

    this.io.on("connection", async (socket: AuthenticatedSocket) => {
      const user = socket.user!;

      try {
        logger.info(`User connected: ${user.username} (${socket.id})`);

        // Setup event handlers BEFORE joining rooms and broadcasting
        this._setupBasicEventHandlers(socket, user);
        this._setupSpecializedHandlers(socket, user);

        // Register handshake handling and timeout immediately to avoid race conditions
        // where the client emits "handshake:request" right after connect but the server
        // hasn't registered the handler yet.
        this._setupHandshakeHandling(socket, user);

        // Update session activity
        await this._updateSocketSessionActivity(socket);

        // Track socket connection in session
        await this._trackSocketConnection(socket, user);

        // Check connection state and handle errors
        if (!this._validateConnectionState(socket, user)) {
          return;
        }

        // Add connection to manager (expects Socket instance)
        this.connectionManager!.addConnection(socket as unknown as Socket, user);

        // Join user-specific room
        await this._joinUserRoom(socket, user);

        // Enrich with geolocation if available
        this._enrichWithGeolocation(socket, user);

        // Deliver any pending notifications
        await this._deliverPendingNotifications(socket, user);

        // Signal that all handlers are ready - CRITICAL for race condition fix
        socket.emit(SOCKET_EVENTS.SERVER_READY, {
          timestamp: Date.now(),
          serverId: socket.id,
          userId: user.id,
          handlersSetup: true
        });

        // Broadcast updated online users
        this._broadcastOnlineUsers();

        logger.debug(`Connection setup completed for ${user.username} (${socket.id})`);
      } catch (error) {
        logger.error(`Error setting up connection for ${user.username}: ${(error as Error).message}`);
        socket.disconnect(true);
      }
    });
  }

  /**
   * Validate connection state
   * @param socket - Socket instance
   * @param user - User data
   * @returns True if connection is valid
   * @private
   */
  private _validateConnectionState(socket: AuthenticatedSocket, user: UserInfo): boolean {
    if (!this.connectionManager) {
      return false;
    }

    // Check rate limiting
    if (!this.connectionManager.checkRateLimit(socket.id, "connection")) {
      logger.warn(`Rate limit exceeded for ${user.username} (${socket.id})`);
      socket.emit("error", this._createErrorResponse("RATE_LIMIT_EXCEEDED", "Too many connection attempts"));
      socket.disconnect(true);
      return false;
    }

    // Check maximum connections per user using available API
    const userConnections = this.connectionManager.findUserSockets(
      user.id,
      this.io as any,
    );
    if (userConnections.length >= this.config.MAX_CONNECTIONS_PER_USER) {
      logger.warn(`Maximum connections exceeded for ${user.username} (${socket.id})`);
      socket.emit("error", this._createErrorResponse("MAX_CONNECTIONS_EXCEEDED", "Maximum connections per user exceeded"));
      socket.disconnect(true);
      return false;
    }

    return true;
  }

  /**
   * Join user-specific room
   * @param socket - Socket instance
   * @param user - User data
   * @private
   */
  private async _joinUserRoom(socket: AuthenticatedSocket, user: UserInfo): Promise<void> {
    try {
      await socket.join(`user:${user.id}`);
      await socket.join(`role:${user.role}`);

      if (user.kanwil) {
        await socket.join(`kanwil:${user.kanwil}`);
      }

      if (user.kppn) {
        await socket.join(`kppn:${user.kppn}`);
      }

      await socket.join("channel:dashboard");

      logger.debug(`${user.username} joined rooms: user:${user.id}, role:${user.role}`);
    } catch (error) {
      logger.error(`Error joining rooms for ${user.username}: ${(error as Error).message}`);
    }
  }

  /**
   * Enrich connection with geolocation data
   * @param socket - Socket instance
   * @param user - User data
   * @private
   */
  private _enrichWithGeolocation(socket: AuthenticatedSocket, user: UserInfo): void {
    try {
      const clientIP = socket.handshake.address || socket.conn.remoteAddress || "unknown";
      const userAgent = socket.handshake.headers["user-agent"] || "unknown";

      if (this.connectionManager) {
        this.connectionManager.updateSocketInfo(socket.id, {
          address: clientIP,
          connectedAt: new Date().toISOString(),
        });
      }

      logger.debug(`Enriched connection for ${user.username} with IP: ${clientIP}`);
    } catch (error) {
      logger.debug(`Failed to enrich geolocation for ${user.username}: ${(error as Error).message}`);
    }
  }

  /**
   * Deliver pending notifications
   * @param socket - Socket instance
   * @param user - User data
   * @private
   */
  private async _deliverPendingNotifications(socket: AuthenticatedSocket, user: UserInfo): Promise<void> {
    try {
      // This would integrate with a notification service
      // For now, just log that we would deliver notifications
      logger.debug(`Would deliver pending notifications for ${user.username}`);
    } catch (error) {
      logger.debug(`Failed to deliver pending notifications for ${user.username}: ${(error as Error).message}`);
    }
  }

  /**
   * Setup handshake handling
   * @param socket - Socket instance
   * @param user - User data
   * @private
   */
  private _setupHandshakeHandling(socket: AuthenticatedSocket, user: UserInfo): void {
    if (!this.connectionManager) {
      return;
    }

    // Set handshake timeout
    this.connectionManager.setHandshakeTimeout(socket.id, () => {
      logger.warn(`Handshake timeout for ${user.username} (${socket.id})`);
      socket.emit("error", this._createErrorResponse("HANDSHAKE_TIMEOUT", "Handshake timeout"));
      socket.disconnect(true);
    });

    // Handle handshake request
    socket.on("handshake:request", (data) => {
      try {
        logger.debug(`Handshake request from ${user.username} (${socket.id})`);

        // Clear handshake timeout
        this.connectionManager!.clearHandshakeTimeout(socket.id);

        // Rate limiting check
        if (!this.connectionManager!.checkRateLimit(socket.id, "handshake:request")) {
          socket.emit(
            "error",
            this._createErrorResponse(
              "RATE_LIMIT_EXCEEDED",
              "Rate limit exceeded for handshake requests",
            ),
          );
          return;
        }

        // Validate input
        const validation = this._validateInput(data || {});
        if (!validation.isValid) {
          socket.emit(
            "handshake:response",
            this._createErrorResponse("INVALID_INPUT", validation.error || "Invalid input"),
          );
          return;
        }

        // Send success response
        const successResponse = this._createSuccessResponse(
          {
            serverId: socket.id,
            userId: user.id,
            username: user.username,
            serverTime: new Date().toISOString(),
          },
          "Socket ready for messaging",
        );

        socket.emit("handshake:response", successResponse);
        logger.info(`Handshake successful for ${user.username}`);
      } catch (error) {
        logger.error(`Handshake error for ${user.username}: ${(error as Error).message}`);
        socket.emit(
          "handshake:response",
          this._createErrorResponse("HANDSHAKE_ERROR", "Handshake failed"),
        );
      }
    });
  }

  /**
   * Update session activity for socket events
   * @param socket - Socket instance
   * @private
   */
  private async _updateSocketSessionActivity(socket: AuthenticatedSocket): Promise<void> {
    try {
      const token = this._extractAuthToken(socket);
      if (token) {
        await SessionService.updateSessionActivity(token);
      }
    } catch (error) {
      logger.debug(`Failed to update session activity: ${(error as Error).message}`);
    }
  }

  /**
   * Track socket connection in session
   * @param socket - Socket instance
   * @param user - User data
   * @private
   */
  private async _trackSocketConnection(socket: AuthenticatedSocket, user: UserInfo): Promise<void> {
    try {
      const token = this._extractAuthToken(socket);
      if (token) {
        await SessionService.trackSocketConnection(token, socket.id);
        logger.debug(`Tracked socket connection for ${user.username} (${socket.id})`);
      }
    } catch (error) {
      logger.debug(`Failed to track socket connection: ${(error as Error).message}`);
    }
  }

  /**
   * Track socket disconnection in session
   * @param socket - Socket instance
   * @private
   */
  private async _trackSocketDisconnection(socket: AuthenticatedSocket): Promise<void> {
    try {
      const token = this._extractAuthToken(socket);
      if (token) {
        await SessionService.trackSocketDisconnection(token);
        logger.debug(`Tracked socket disconnection for socket ${socket.id}`);
      }
    } catch (error) {
      logger.debug(`Failed to track socket disconnection: ${(error as Error).message}`);
    }
  }

  /**
   * Setup basic event handlers
   * @param socket - Socket instance
   * @param user - User data
   * @private
   */
  private _setupBasicEventHandlers(socket: AuthenticatedSocket, user: UserInfo): void {
    // Heartbeat/ping handler to keep sessions alive
    socket.on("ping", async (callback) => {
      try {
        // Update session activity on heartbeat
        await this._updateSocketSessionActivity(socket);

        // Update connection manager activity
        this.connectionManager!.updateUserActivity(user.id);

        // Respond with pong and current timestamp
        const response = {
          success: true,
          timestamp: new Date().toISOString(),
          message: "pong",
        };

        if (typeof callback === "function") {
          callback(response);
        } else {
          socket.emit("pong", response);
        }

        logger.debug(`Heartbeat received from ${user.username} (${socket.id})`);
      } catch (error) {
        logger.error(`Error handling heartbeat for ${user.username}: ${(error as Error).message}`);
        const errorResponse = this._createErrorResponse(
          "HEARTBEAT_ERROR",
          "Failed to process heartbeat",
        );

        if (typeof callback === "function") {
          callback(errorResponse);
        } else {
          socket.emit("error", errorResponse);
        }
      }
    });

    // Session refresh handler
    socket.on("session:refresh", async (callback) => {
      try {
        // Update session activity
        await this._updateSocketSessionActivity(socket);

        // Get current session info
        const sessionInfo = {
          userId: user.id,
          username: user.username,
          lastActivity: new Date().toISOString(),
          socketId: socket.id,
        };

        const response = this._createSuccessResponse(sessionInfo, "Session refreshed");

        if (typeof callback === "function") {
          callback(response);
        } else {
          socket.emit("session:refreshed", response);
        }

        logger.debug(`Session refreshed for ${user.username} (${socket.id})`);
      } catch (error) {
        logger.error(`Error refreshing session for ${user.username}: ${(error as Error).message}`);
        const errorResponse = this._createErrorResponse(
          "SESSION_REFRESH_ERROR",
          "Failed to refresh session",
        );

        if (typeof callback === "function") {
          callback(errorResponse);
        } else {
          socket.emit("error", errorResponse);
        }
      }
    });

    // Online users handler
    socket.on("users:get-online", async () => {
      try {
        // Update session activity
        await this._updateSocketSessionActivity(socket);

        if (!this.connectionManager!.checkRateLimit(socket.id, "users:get-online")) {
          socket.emit(
            "error",
            this._createErrorResponse("RATE_LIMIT_EXCEEDED", "Rate limit exceeded"),
          );
          return;
        }

        const onlineUsers = this.connectionManager!.getOnlineUsersList();
        socket.emit("users:online", this._createSuccessResponse({ users: onlineUsers }));
        socket.emit("users:online:v2", this._createSuccessResponse({ users: onlineUsers }));
      } catch (error) {
        logger.error(`Error getting online users for ${user.username}: ${(error as Error).message}`);
        socket.emit(
          "error",
          this._createErrorResponse("GET_USERS_ERROR", "Failed to get online users"),
        );
      }
    });

    // Disconnect handler
    socket.on("disconnect", (reason) => {
      try {
        logger.info(`User disconnected: ${user.username} (${socket.id}), reason: ${reason}`);

        // Update session activity on disconnection (final activity update)
        this._updateSocketSessionActivity(socket).catch((error) => {
          logger.warn(`Failed to update session activity on disconnection: ${(error as Error).message}`);
        });

        // Track socket disconnection in session
        this._trackSocketDisconnection(socket).catch((error) => {
          logger.warn(`Failed to track socket disconnection: ${(error as Error).message}`);
        });

        // Cleanup connection with proper parameters
        this.connectionManager!.removeConnection(socket.id, user.id);

        // Broadcast updated online users
        this._broadcastOnlineUsers();

        logger.debug(`Cleanup completed for ${user.username} (${socket.id})`);
      } catch (error) {
        logger.error(`Error during socket disconnect cleanup: ${(error as Error).message}`);
      }
    });

    // Error handler
    socket.on("error", (error) => {
      logger.error(`Socket error for ${user.username} (${socket.id}): ${(error as Error).message}`);
    });
  }

  /**
   * Setup specialized handlers
   * @param socket - Socket instance
   * @param user - User data
   * @private
   */
  private _setupSpecializedHandlers(socket: AuthenticatedSocket, user: UserInfo): void {
    for (const [name, handler] of this.handlers) {
      try {
        handler.setup(this.io!, socket, user, this.connectionManager!);
        logger.debug(`Setup specialized handler ${name} for ${user.username}`);
      } catch (error) {
        logger.error(`Error setting up handler ${name} for ${user.username}: ${(error as Error).message}`);
      }
    }
  }

  /**
   * Broadcast online users list
   * @private
   */
  private _broadcastOnlineUsers(): void {
    try {
      const onlineUsers = this.connectionManager!.getOnlineUsersList();
      this.io!.emit("users:online", this._createSuccessResponse({ users: onlineUsers }));
      this.io!.emit("users:online:v2", this._createSuccessResponse({ users: onlineUsers }));
    } catch (error) {
      logger.error("Error broadcasting online users:", error);
    }
  }

  /**
   * Setup error handling
   * @private
   */
  private _setupErrorHandling(): void {
    this.io!.on("error", (error) => {
      logger.error(`Socket.IO server error: ${(error as Error).message}`);
    });

    // Handle connection errors
    this.io!.engine.on("connection_error", (err: any) => {
      logger.error("Socket.IO connection error:", {
        message: err.message,
        description: err.description,
        context: err.context,
        type: err.type,
      });
    });
  }

  /**
   * Initialize periodic cleanup
   * @private
   */
  private _initializeCleanup(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }

    // In test environment, avoid background intervals to prevent open handles in Jest
    if (process.env.NODE_ENV === "test") {
      this.cleanupInterval = null;
    } else {
      this.cleanupInterval = setInterval(() => {
        if (!this.isShuttingDown) {
          this.connectionManager!.performPeriodicCleanup();
        }
      }, this.config.CLEANUP_INTERVAL);
    }

    logger.info("Initialized periodic cleanup for socket core");
  }

  /**
   * Validate input data
   * @param data - Input data
   * @param requiredFields - Required field names
   * @returns Validation result
   * @private
   */
  private _validateInput(data: any, requiredFields: string[] = []): ValidationResult {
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

  /**
   * Create standardized error response
   * @param code - Error code
   * @param message - Error message
   * @param details - Additional details
   * @returns Error response
   * @private
   */
  private _createErrorResponse(code: string, message: string, details: any = null): ErrorResponse {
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

  /**
   * Create standardized success response
   * @param data - Response data
   * @param message - Success message
   * @returns Success response
   * @private
   */
  private _createSuccessResponse(data: any = null, message: string | null = null): SuccessResponse {
    return {
      success: true,
      data,
      message,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Graceful shutdown
   */
  shutdown(): void {
    try {
      logger.info("Shutting down Socket.IO core...");
      this.isShuttingDown = true;

      // Clear cleanup interval
      if (this.cleanupInterval) {
        clearInterval(this.cleanupInterval);
        this.cleanupInterval = null;
      }

      // Shutdown connection manager
      if (this.connectionManager) {
        this.connectionManager.shutdown();
      }

      // Shutdown handlers
      for (const [name, handler] of this.handlers) {
        try {
          if (typeof handler.shutdown === "function") {
            handler.shutdown();
          }
        } catch (error) {
          logger.error(`Error shutting down handler ${name}: ${(error as Error).message}`);
        }
      }

      // Close socket server
      if (this.io) {
        this.io.close();
        this.io = null;
      }

      logger.info("Socket.IO core shutdown completed");
    } catch (error) {
      logger.error(`Error during socket core shutdown: ${(error as Error).message}`);
    }
  }

  /**
   * Get connection statistics
   * @returns Connection statistics
   */
  getConnectionStats(): any {
    if (!this.connectionManager) {
      return null;
    }
    return this.connectionManager.getConnectionStats();
  }

  /**
   * Check if user is connected
   * @param userId - User ID
   * @returns True if connected
   */
  isUserConnected(userId: string): boolean {
    if (!this.connectionManager) {
      return false;
    }
    return this.connectionManager.isUserConnected(userId);
  }

  /**
   * Find user sockets
   * @param userId - User ID
   * @returns Array of socket instances
   */
  findUserSockets(userId: string): Socket[] {
    if (!this.connectionManager || !this.io) {
      return [];
    }
    return this.connectionManager.findUserSockets(userId, this.io);
  }

  /**
   * Get all connected user IDs
   * @returns Array of user IDs
   */
  getConnectedUserIds(): string[] {
    if (!this.connectionManager) {
      return [];
    }
    return this.connectionManager.getConnectedUserIds();
  }

  /**
   * Broadcast data update to specific rooms
   * @param type - Update type
   * @param data - Update data
   * @param filter - Room filter
   */
  broadcastDataUpdate(type: string, data: any, filter?: DataUpdateFilter): void {
    try {
      if (!this.io) {
        logger.warn("Cannot broadcast data update: Socket.IO not initialized");
        return;
      }

      let targetRoom = "channel:dashboard";

      if (filter) {
        if (filter.kanwil) {
          targetRoom = `kanwil:${filter.kanwil}`;
        } else if (filter.kppn) {
          targetRoom = `kppn:${filter.kppn}`;
        } else if (filter.role) {
          targetRoom = `role:${filter.role}`;
        }
      }

      const updateData = this._createSuccessResponse(
        {
          type,
          data,
          filter,
        },
        "Data update",
      );

      this.io.to(targetRoom).emit("data:update", updateData);
      logger.debug(`Broadcasted data update of type ${type} to room ${targetRoom}`);
    } catch (error) {
      logger.error(`Error broadcasting data update: ${(error as Error).message}`);
    }
  }

  /**
   * Send notification to specific users
   * @param notification - Notification data
   * @param userIds - Target user IDs
   */
  sendNotificationToUsers(notification: NotificationData, userIds: string[]): void {
    try {
      if (!this.io || !Array.isArray(userIds)) {
        logger.error("sendNotificationToUsers: Invalid parameters");
        return;
      }

      const notificationData = this._createSuccessResponse(notification);

      userIds.forEach((userId) => {
        if (this.connectionManager!.isUserConnected(userId)) {
          this.io!.to(`user:${userId}`).emit("notification:new", notification);
          this.io!.to(`user:${userId}`).emit("notification:new:v2", notificationData);
        }
      });

      logger.debug(`Sent notification to ${userIds.length} users`);
    } catch (error) {
      logger.error(`Error sending notification to users: ${(error as Error).message}`);
    }
  }
}

// Export singleton instance
export const socketCore = new SocketCore();

// Export class for testing
export default SocketCore;