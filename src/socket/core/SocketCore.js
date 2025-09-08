import { Server } from "socket.io";
import { verifyAccessToken } from "../../utils/jwt.js";
import { User } from "../../models/index.js";
import SessionService from "../../services/sessionService.js";
import {
  authRecoveryManager,
  authErrorReporter,
} from "../../utils/auth-recovery.js";
import {
  AuthenticationError,
  AUTH_ERROR_CATEGORIES,
} from "../../utils/auth-fallback.js";
import logger from "../../config/logger.js";
import { ConnectionManager } from "./ConnectionManager.js";
import {
  lookupIpLocation,
  extractIpFromHeaders,
} from "../../utils/ip-location.js";

/**
 * SocketCore - Unified Socket.IO server management
 *
 * This class serves as the single entry point for all socket functionality,
 * handling server initialization, authentication middleware, and connection management.
 * It delegates specialized functionality to dedicated handlers while maintaining
 * centralized control over the socket infrastructure.
 */
export class SocketCore {
  constructor() {
    this.io = null;
    this.connectionManager = null;
    this.handlers = new Map();
    this.cleanupInterval = null;
    this.isShuttingDown = false;

    // Configuration constants
    this.config = {
      HANDSHAKE_TIMEOUT: 10000, // 10 seconds
      MAX_CONNECTION_ATTEMPTS: 5,
      CONNECTION_BLOCK_DURATION: 300000, // 5 minutes
      CLEANUP_INTERVAL: 30000, // 30 seconds
      RATE_LIMIT_WINDOW: 60000, // 1 minute
      RATE_LIMIT_MAX_EVENTS: 100, // Max events per window
    };
  }

  /**
   * Initialize the Socket.IO server with comprehensive configuration
   * @param {http.Server} server - HTTP server instance
   * @param {Object} corsOptions - CORS configuration
   * @returns {Server} Socket.IO server instance
   */
  initialize(server, corsOptions) {
    try {
      logger.info("Initializing Socket.IO server...");

      // Create Socket.IO server with optimized configuration
      this.io = new Server(server, {
        cors: corsOptions,
        path: process.env.SOCKET_IO_PATH || "/socket.io",
        transports: ["websocket", "polling"],
        pingTimeout: 60000,
        pingInterval: 25000,
        upgradeTimeout: 10000,
        maxHttpBufferSize: 1e6, // 1MB
        allowEIO3: true,
        // Additional performance optimizations
        serveClient: false, // Don't serve client files
        allowUpgrades: true,
        perMessageDeflate: {
          threshold: 1024,
          concurrencyLimit: 10,
          memLevel: 7,
        },
      });

      // Initialize connection manager
      this.connectionManager = new ConnectionManager();

      // Setup authentication middleware
      this._setupAuthenticationMiddleware();

      // Setup connection handling
      this._setupConnectionHandling();

      // Initialize periodic cleanup
      this._initializeCleanup();

      // Setup error handling
      this._setupErrorHandling();

      logger.info("Socket.IO server initialized successfully");
      return this.io;
    } catch (error) {
      logger.error("Failed to initialize Socket.IO server:", error);
      throw error;
    }
  }

  /**
   * Register a specialized handler with the socket core
   * @param {string} name - Handler name
   * @param {Object} handler - Handler instance with setup method
   */
  registerHandler(name, handler) {
    try {
      if (!handler || typeof handler.setup !== "function") {
        throw new Error(`Handler ${name} must have a setup method`);
      }

      this.handlers.set(name, handler);
      logger.debug(`Registered socket handler: ${name}`);
    } catch (error) {
      logger.error(`Failed to register handler ${name}:`, error);
      throw error;
    }
  }

  /**
   * Get the Socket.IO server instance
   * @returns {Server|null} Socket.IO server instance
   */
  getIO() {
    return this.io;
  }

  /**
   * Get the connection manager instance
   * @returns {ConnectionManager|null} Connection manager instance
   */
  getConnectionManager() {
    return this.connectionManager;
  }

  /**
   * Setup comprehensive authentication middleware
   * @private
   */
  _setupAuthenticationMiddleware() {
    this.io.use(async (socket, next) => {
      const startTime = Date.now();
      const socketId = socket.id;
      const clientAddress = socket.handshake.address;
      const userAgent = socket.handshake.headers["user-agent"];

      try {
        logger.debug(
          `[Socket Auth] Starting authentication for socket ${socketId}`
        );

        // Extract authentication token
        const token = this._extractAuthToken(socket);
        if (!token) {
          logger.warn(`Connection attempt without token from ${clientAddress}`);
          const err = new Error("AUTH_REQUIRED");
          err.data = this._createErrorResponse(
            "AUTH_REQUIRED",
            "Authentication token required"
          ).error;
          return next(err);
        }

        // Verify token and get user
        const { user, decoded } = await this._verifyTokenAndUser(
          socket,
          token,
          socketId,
          clientAddress
        );

        // Check connection attempts
        if (!this.connectionManager.checkConnectionAttempts(user.id)) {
          logger.warn(
            `User ${user.username} blocked due to excessive connection attempts`
          );
          const err = new Error("TOO_MANY_ATTEMPTS");
          err.data = this._createErrorResponse(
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
        logger.info(
          `Authentication successful for ${user.username} (${socketId}) in ${authDuration}ms`
        );

        // Reset connection attempts on successful authentication
        this.connectionManager.resetConnectionAttempts(user.id);

        next();
      } catch (error) {
        const authDuration = Date.now() - startTime;
        logger.error(
          `Socket authentication error for ${socketId}: ${error.message}`,
          {
            authDuration,
            clientAddress,
            userAgent: userAgent?.substring(0, 50) + "...",
          }
        );

        // Report error for analytics
        authErrorReporter.reportError(error, {
          path: "/socket.io",
          method: "SOCKET_CONNECTION",
          userAgent,
          ip: clientAddress,
          sessionId: socketId,
        });

        const err = new Error("AUTH_ERROR");
        err.data = this._createErrorResponse(
          "AUTH_ERROR",
          "Authentication failed"
        ).error;
        return next(err);
      }
    });
  }

  /**
   * Extract authentication token from socket handshake
   * @param {Socket} socket - Socket instance
   * @returns {string|null} Authentication token
   * @private
   */
  _extractAuthToken(socket) {
    // Try auth object first
    let token = socket.handshake.auth?.token;

    // If no token in auth object, try cookies
    if (!token) {
      const cookies = socket.handshake.headers.cookie;
      if (cookies) {
        const cookieObj = {};
        cookies.split(";").forEach((cookie) => {
          const [name, value] = cookie.trim().split("=");
          if (name && value) {
            cookieObj[name] = decodeURIComponent(value);
          }
        });

        // Try multiple possible cookie names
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
            logger.debug(`Found authentication token in cookie '${tokenName}'`);
            break;
          }
        }
      }
    }

    return token;
  }

  /**
   * Verify token and retrieve user data
   * @param {Socket} socket - Socket instance
   * @param {string} token - Authentication token
   * @param {string} socketId - Socket ID for logging
   * @param {string} clientAddress - Client address for logging
   * @returns {Object} User and decoded token data
   * @private
   */
  async _verifyTokenAndUser(socket, token, socketId, clientAddress) {
    let decoded, user, refreshedToken = null;

    try {
      // Verify JWT token using optimized util
      const { payload } = await verifyAccessToken(token);
      decoded = payload;
      logger.debug(`JWT verification successful for socket ${socketId}`);

      // Check if token is near expiration (within 1 hour)
      const now = Math.floor(Date.now() / 1000);
      const timeUntilExpiry = decoded.exp - now;
      const shouldRefresh = timeUntilExpiry < 3600; // 1 hour

      // Validate active session for this token
      const session = await SessionService.getSessionByToken(token);
      if (!session) {
        throw new Error("Session not found or inactive");
      }

      // Get user from database (or from session if available)
      user = session.user || (await User.findByPk(decoded.userId));
      if (!user) {
        throw new Error("User not found in database");
      }

      // Check user status
      if (user.status !== "active") {
        throw new Error(`User account is inactive (status: ${user.status})`);
      }

      // Refresh token if needed and session is still valid
      if (shouldRefresh && session.status === 'active') {
        try {
          const refreshResult = await SessionService.refreshSession(session.id);
          if (refreshResult && refreshResult.accessToken) {
            refreshedToken = refreshResult.accessToken;
            logger.info(`Token refreshed for user ${user.username} (${socketId})`);
            
            // Emit token refresh event to client
            socket.emit('auth:token-refreshed', {
              success: true,
              accessToken: refreshedToken,
              expiresIn: '8h',
              message: 'Token refreshed successfully'
            });
          }
        } catch (refreshError) {
          logger.warn(`Failed to refresh token for ${user.username}: ${refreshError.message}`);
          // Continue with existing token if refresh fails
        }
      }
    } catch (tokenError) {
      logger.debug(
        `Token verification failed for socket ${socketId}, attempting recovery`
      );

      // Attempt authentication recovery
      try {
        const authError = new AuthenticationError(
          tokenError.message,
          AUTH_ERROR_CATEGORIES.TOKEN_ISSUES,
          tokenError.name === "TokenExpiredError"
            ? "EXPIRED"
            : "INVALID_SIGNATURE",
          true
        );

        const recoveryRequest = {
          headers: socket.handshake.headers,
          cookies: socket.handshake.auth.cookies || {},
          query: socket.handshake.query,
          path: "/socket.io",
          method: "GET",
          ip: clientAddress,
        };

        const recoveryResult = await authRecoveryManager.recoverAuthentication(
          recoveryRequest,
          authError,
          {
            allowGuest: false,
            allowAnonymous: false,
            socketConnection: true,
          }
        );

        if (recoveryResult.success) {
          logger.info(
            `Authentication recovery successful for socket ${socketId}`
          );
          decoded = recoveryResult.user;
          // Validate active session for the provided token as well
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
        logger.error(
          `Authentication recovery failed for socket ${socketId}: ${recoveryError.message}`
        );
        throw tokenError; // Throw original error
      }
    }

    return { user, decoded, refreshedToken };
  }

  /**
   * Setup connection handling logic
   * @private
   */
  _setupConnectionHandling() {
    this.io.on("connection", (socket) => {
      try {
        const { user } = socket;
        logger.info(
          `User connected: ${user.username} (${socket.id}) from ${socket.handshake.address}`
        );

        // Update session activity on connection and track socket connection
        this._updateSocketSessionActivity(socket).catch(error => {
          logger.warn(`Failed to update session activity on connection: ${error.message}`);
        });
        
        // Track socket connection in session
        this._trackSocketConnection(socket).catch(error => {
          logger.warn(`Failed to track socket connection: ${error.message}`);
        });

        // Validate connection state
        if (!this._validateConnectionState(socket, user)) {
          return;
        }

        // Add connection to manager
        const socketInfo = this.connectionManager.addConnection(socket, user);
        if (!socketInfo) {
          logger.error(`Failed to add connection for user ${user.username}`);
          socket.emit(
            "error",
            this._createErrorResponse(
              "CONNECTION_ERROR",
              "Failed to establish connection"
            )
          );
          socket.disconnect(true);
          return;
        }

        // Join user to appropriate rooms
        this._joinUserRooms(socket, user);

        // Attempt to enrich with geolocation based on IP, non-blocking
        (async () => {
          try {
            const clientIp = extractIpFromHeaders(
              socket.handshake.headers,
              socket.handshake.address
            );
            const location = await lookupIpLocation(clientIp);
            if (location) {
              const updated = this.connectionManager.setLocation(
                socket.id,
                location
              );
              if (updated) {
                // Broadcast updated online users list so UI shows location
                this._broadcastOnlineUsers();
              }
            }
          } catch (e) {
            logger.debug(
              `Geolocation enrichment failed for ${socket.id}: ${e.message}`
            );
          }
        })();

        // Setup handshake handling
        this._setupHandshakeHandling(socket, user);

        // Setup basic event handlers
        this._setupBasicEventHandlers(socket, user);

        // Setup specialized handlers
        this._setupSpecializedHandlers(socket, user);

        // Deliver any pending unread notifications for this user
        (async () => {
          try {
            const { Notification, NotificationRead } = await import(
              "../../models/index.js"
            );
            const { Op } = await import("sequelize");
            const now = new Date();
            const pending = await Notification.findAll({
              where: {
                [Op.and]: [
                  {
                    [Op.or]: [
                      { recipients: "all" },
                      { recipients: { [Op.like]: `%"${user.id}"%` } },
                    ],
                  },
                  {
                    [Op.or]: [
                      { expires_at: null },
                      { expires_at: { [Op.gt]: now } },
                    ],
                  },
                ],
              },
              include: [
                {
                  model: NotificationRead,
                  as: "reads",
                  where: { user_id: user.id },
                  required: false,
                },
              ],
              order: [["created_at", "ASC"]],
            });

            const unread = pending.filter(
              (n) => !n.reads || n.reads.length === 0
            );
            for (const n of unread) {
              const payload = {
                id: n.id,
                title: n.title,
                message: n.message,
                type: n.type,
                priority: n.priority,
                sender: undefined,
                recipients: n.recipients,
                createdAt: n.created_at,
                expiresAt: n.expires_at,
              };
              socket.emit("notification:new", payload);
              socket.emit("notification:new:v2", {
                success: true,
                data: payload,
                timestamp: new Date().toISOString(),
              });
            }
          } catch (e) {
            logger.warn(
              "Failed to deliver pending notifications on connect:",
              e.message
            );
          }
        })();

        // Broadcast updated online users
        this._broadcastOnlineUsers();

        logger.debug(
          `Connection setup completed for ${user.username} (${socket.id})`
        );
      } catch (error) {
        logger.error(`Error in connection handler: ${error.message}`);
        socket.emit(
          "error",
          this._createErrorResponse(
            "CONNECTION_ERROR",
            "Connection setup failed"
          )
        );
        socket.disconnect(true);
      }
    });
  }

  /**
   * Validate connection state
   * @param {Socket} socket - Socket instance
   * @param {Object} user - User data
   * @returns {boolean} True if valid
   * @private
   */
  _validateConnectionState(socket, user) {
    if (!socket.userId || !socket.user || socket.userId !== user.id) {
      logger.error(
        `Authentication state mismatch for user ${user.id} socket ${socket.id}`
      );
      socket.emit(
        "error",
        this._createErrorResponse(
          "AUTH_STATE_MISMATCH",
          "Authentication state mismatch"
        )
      );
      socket.disconnect(true);
      return false;
    }
    return true;
  }

  /**
   * Join user to appropriate rooms
   * @param {Socket} socket - Socket instance
   * @param {Object} user - User data
   * @private
   */
  _joinUserRooms(socket, user) {
    const rooms = [];

    try {
      // Personal room
      const userRoom = `user:${user.id}`;
      socket.join(userRoom);
      rooms.push(userRoom);

      // Role-based room
      const roleRoom = `role:${user.role}`;
      socket.join(roleRoom);
      rooms.push(roleRoom);

      // Kanwil room (if applicable)
      if (user.kdkanwil) {
        const kanwilRoom = `kanwil:${user.kdkanwil}`;
        socket.join(kanwilRoom);
        rooms.push(kanwilRoom);
      }

      // KPPN room (if applicable)
      if (user.kdkppn) {
        const kppnRoom = `kppn:${user.kdkppn}`;
        socket.join(kppnRoom);
        rooms.push(kppnRoom);
      }

      logger.debug(`User ${user.username} joined rooms: ${rooms.join(", ")}`);
      return rooms;
    } catch (error) {
      logger.error(`Error joining rooms for user ${user.username}:`, error);
      return [];
    }
  }

  /**
   * Setup handshake handling
   * @param {Socket} socket - Socket instance
   * @param {Object} user - User data
   * @private
   */
  _setupHandshakeHandling(socket, user) {
    // Set handshake timeout using connection manager
    this.connectionManager.setHandshakeTimeout(socket.id, () => {
      logger.warn(`Handshake timeout for user ${user.username} (${socket.id})`);
      socket.emit(
        "error",
        this._createErrorResponse("HANDSHAKE_TIMEOUT", "Handshake timeout")
      );
      socket.disconnect(true);
    });

    // Handle handshake request
    socket.on("handshake:request", (data) => {
      try {
        logger.debug(`Handshake request from ${user.username} (${socket.id})`);

        // Clear handshake timeout
        this.connectionManager.clearHandshakeTimeout(socket.id);

        // Rate limiting check
        if (
          !this.connectionManager.checkRateLimit(socket.id, "handshake:request")
        ) {
          socket.emit(
            "error",
            this._createErrorResponse(
              "RATE_LIMIT_EXCEEDED",
              "Rate limit exceeded for handshake requests"
            )
          );
          return;
        }

        // Validate input
        const validation = this._validateInput(data || {});
        if (!validation.isValid) {
          socket.emit(
            "handshake:response",
            this._createErrorResponse("INVALID_INPUT", validation.error)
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
          "Socket ready for messaging"
        );

        socket.emit("handshake:response", successResponse);
        logger.info(`Handshake successful for ${user.username}`);
      } catch (error) {
        logger.error(`Handshake error for ${user.username}: ${error.message}`);
        socket.emit(
          "handshake:response",
          this._createErrorResponse("HANDSHAKE_ERROR", "Handshake failed")
        );
      }
    });
  }

  /**
   * Update session activity for socket events
   * @param {Socket} socket - Socket instance
   * @private
   */
  async _updateSocketSessionActivity(socket) {
    try {
      const token = this._extractAuthToken(socket);
      if (token) {
        await SessionService.updateSessionActivity(token);
      }
    } catch (error) {
      logger.debug(`Failed to update session activity: ${error.message}`);
    }
  }

  /**
   * Track socket connection in session
   * @param {Socket} socket - Socket instance
   * @param {Object} user - User data
   * @private
   */
  async _trackSocketConnection(socket, user) {
    try {
      const token = this._extractAuthToken(socket);
      if (token) {
        await SessionService.trackSocketConnection(token, {
          socketId: socket.id,
          userId: user.id,
          username: user.username,
          connectedAt: new Date().toISOString(),
          ipAddress: socket.handshake.address
        });
        logger.debug(`Tracked socket connection for ${user.username} (${socket.id})`);
      }
    } catch (error) {
      logger.debug(`Failed to track socket connection: ${error.message}`);
    }
  }

  /**
   * Track socket disconnection in session
   * @param {Socket} socket - Socket instance
   * @private
   */
  async _trackSocketDisconnection(socket) {
    try {
      const token = this._extractAuthToken(socket);
      if (token) {
        await SessionService.trackSocketDisconnection(token, {
          socketId: socket.id,
          disconnectedAt: new Date().toISOString()
        });
        logger.debug(`Tracked socket disconnection for socket ${socket.id}`);
      }
    } catch (error) {
      logger.debug(`Failed to track socket disconnection: ${error.message}`);
    }
  }

  /**
   * Setup basic event handlers
   * @param {Socket} socket - Socket instance
   * @param {Object} user - User data
   * @private
   */
  _setupBasicEventHandlers(socket, user) {
    // Heartbeat/ping handler to keep sessions alive
    socket.on("ping", async (callback) => {
      try {
        // Update session activity on heartbeat
        await this._updateSocketSessionActivity(socket);
        
        // Update connection manager activity
        this.connectionManager.updateUserActivity(user.id);
        
        // Respond with pong and current timestamp
        const response = {
          success: true,
          timestamp: new Date().toISOString(),
          message: "pong"
        };
        
        if (typeof callback === 'function') {
          callback(response);
        } else {
          socket.emit("pong", response);
        }
        
        logger.debug(`Heartbeat received from ${user.username} (${socket.id})`);
      } catch (error) {
        logger.error(
          `Error handling heartbeat for ${user.username}: ${error.message}`
        );
        const errorResponse = this._createErrorResponse(
          "HEARTBEAT_ERROR",
          "Failed to process heartbeat"
        );
        
        if (typeof callback === 'function') {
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
          socketId: socket.id
        };
        
        const response = this._createSuccessResponse(sessionInfo, "Session refreshed");
        
        if (typeof callback === 'function') {
          callback(response);
        } else {
          socket.emit("session:refreshed", response);
        }
        
        logger.debug(`Session refreshed for ${user.username} (${socket.id})`);
      } catch (error) {
        logger.error(
          `Error refreshing session for ${user.username}: ${error.message}`
        );
        const errorResponse = this._createErrorResponse(
          "SESSION_REFRESH_ERROR",
          "Failed to refresh session"
        );
        
        if (typeof callback === 'function') {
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
        
        if (
          !this.connectionManager.checkRateLimit(socket.id, "users:get-online")
        ) {
          socket.emit(
            "error",
            this._createErrorResponse(
              "RATE_LIMIT_EXCEEDED",
              "Rate limit exceeded"
            )
          );
          return;
        }

        const onlineUsers = this.connectionManager.getOnlineUsersList();
        socket.emit(
          "users:online",
          this._createSuccessResponse({ users: onlineUsers })
        );
        socket.emit(
          "users:online:v2",
          this._createSuccessResponse({ users: onlineUsers })
        );
      } catch (error) {
        logger.error(
          `Error getting online users for ${user.username}: ${error.message}`
        );
        socket.emit(
          "error",
          this._createErrorResponse(
            "GET_USERS_ERROR",
            "Failed to get online users"
          )
        );
      }
    });

    // Disconnect handler
    socket.on("disconnect", (reason) => {
      try {
        logger.info(
          `User disconnected: ${user.username} (${socket.id}), reason: ${reason}`
        );

        // Update session activity on disconnection (final activity update)
        this._updateSocketSessionActivity(socket).catch(error => {
          logger.warn(`Failed to update session activity on disconnection: ${error.message}`);
        });
        
        // Track socket disconnection in session
        this._trackSocketDisconnection(socket).catch(error => {
          logger.warn(`Failed to track socket disconnection: ${error.message}`);
        });

        // Cleanup connection with proper parameters
        this.connectionManager.removeConnection(socket.id, user.id);

        // Broadcast updated online users
        this._broadcastOnlineUsers();

        logger.debug(`Cleanup completed for ${user.username} (${socket.id})`);
      } catch (error) {
        logger.error(
          `Error during socket disconnect cleanup: ${error.message}`
        );
      }
    });

    // Error handler
    socket.on("error", (error) => {
      logger.error(
        `Socket error for ${user.username} (${socket.id}): ${error.message}`
      );
    });
  }

  /**
   * Setup specialized handlers
   * @param {Socket} socket - Socket instance
   * @param {Object} user - User data
   * @private
   */
  _setupSpecializedHandlers(socket, user) {
    for (const [name, handler] of this.handlers) {
      try {
        handler.setup(this.io, socket, user, this.connectionManager);
        logger.debug(`Setup specialized handler ${name} for ${user.username}`);
      } catch (error) {
        logger.error(
          `Error setting up handler ${name} for ${user.username}: ${error.message}`
        );
      }
    }
  }

  /**
   * Broadcast online users list
   * @private
   */
  _broadcastOnlineUsers() {
    try {
      const onlineUsers = this.connectionManager.getOnlineUsersList();
      this.io.emit(
        "users:online",
        this._createSuccessResponse({ users: onlineUsers })
      );
      this.io.emit(
        "users:online:v2",
        this._createSuccessResponse({ users: onlineUsers })
      );
    } catch (error) {
      logger.error("Error broadcasting online users:", error);
    }
  }

  /**
   * Setup error handling
   * @private
   */
  _setupErrorHandling() {
    this.io.on("error", (error) => {
      logger.error(`Socket.IO server error: ${error.message}`);
    });

    // Handle connection errors
    this.io.engine.on("connection_error", (err) => {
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
  _initializeCleanup() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }

    this.cleanupInterval = setInterval(() => {
      if (!this.isShuttingDown) {
        this.connectionManager.performPeriodicCleanup();
      }
    }, this.config.CLEANUP_INTERVAL);

    logger.info("Initialized periodic cleanup for socket core");
  }

  /**
   * Validate input data
   * @param {Object} data - Input data
   * @param {Array} requiredFields - Required field names
   * @returns {Object} Validation result
   * @private
   */
  _validateInput(data, requiredFields = []) {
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
   * @param {string} code - Error code
   * @param {string} message - Error message
   * @param {*} details - Additional details
   * @returns {Object} Error response
   * @private
   */
  _createErrorResponse(code, message, details = null) {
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
   * @param {*} data - Response data
   * @param {string} message - Success message
   * @returns {Object} Success response
   * @private
   */
  _createSuccessResponse(data = null, message = null) {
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
  shutdown() {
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
          logger.error(`Error shutting down handler ${name}: ${error.message}`);
        }
      }

      // Close socket server
      if (this.io) {
        this.io.close();
        this.io = null;
      }

      logger.info("Socket.IO core shutdown completed");
    } catch (error) {
      logger.error(`Error during socket core shutdown: ${error.message}`);
    }
  }

  /**
   * Get connection statistics
   * @returns {Object} Connection statistics
   */
  getConnectionStats() {
    if (!this.connectionManager) {
      return null;
    }
    return this.connectionManager.getConnectionStats();
  }

  /**
   * Check if user is connected
   * @param {string} userId - User ID
   * @returns {boolean} True if connected
   */
  isUserConnected(userId) {
    if (!this.connectionManager) {
      return false;
    }
    return this.connectionManager.isUserConnected(userId);
  }

  /**
   * Find user sockets
   * @param {string} userId - User ID
   * @returns {Array} Array of socket instances
   */
  findUserSockets(userId) {
    if (!this.connectionManager || !this.io) {
      return [];
    }
    return this.connectionManager.findUserSockets(userId, this.io);
  }

  /**
   * Get all connected user IDs
   * @returns {Array} Array of user IDs
   */
  getConnectedUserIds() {
    if (!this.connectionManager) {
      return [];
    }
    return this.connectionManager.getConnectedUserIds();
  }

  /**
   * Broadcast data update to specific rooms
   * @param {string} type - Update type
   * @param {*} data - Update data
   * @param {Object} filter - Room filter
   */
  broadcastDataUpdate(type, data, filter) {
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
        "Data update"
      );

      this.io.to(targetRoom).emit("data:update", updateData);
      logger.debug(
        `Broadcasted data update of type ${type} to room ${targetRoom}`
      );
    } catch (error) {
      logger.error(`Error broadcasting data update: ${error.message}`);
    }
  }

  /**
   * Send notification to specific users
   * @param {Object} notification - Notification data
   * @param {Array} userIds - Target user IDs
   */
  sendNotificationToUsers(notification, userIds) {
    try {
      if (!this.io || !Array.isArray(userIds)) {
        logger.error("sendNotificationToUsers: Invalid parameters");
        return;
      }

      const notificationData = this._createSuccessResponse(notification);

      userIds.forEach((userId) => {
        if (this.connectionManager.isUserConnected(userId)) {
          this.io.to(`user:${userId}`).emit("notification:new", notification);
          this.io
            .to(`user:${userId}`)
            .emit("notification:new:v2", notificationData);
        }
      });

      logger.debug(`Sent notification to ${userIds.length} users`);
    } catch (error) {
      logger.error(`Error sending notification to users: ${error.message}`);
    }
  }
}

// Export singleton instance
export const socketCore = new SocketCore();

// Export class for testing
export default SocketCore;
