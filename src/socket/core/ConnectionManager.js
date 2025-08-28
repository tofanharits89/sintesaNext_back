import logger from "../../config/logger.js";

/**
 * ConnectionManager - Centralized connection state management for Socket.IO
 *
 * This class manages all connection tracking, user sessions, rate limiting,
 * and cleanup operations for the socket system.
 */
export class ConnectionManager {
  constructor() {
    // Enhanced connection tracking with proper memory management
    this.connectedUsers = new Map(); // userId -> Set of socket info objects
    this.socketToUser = new Map(); // socketId -> userId mapping for quick cleanup
    this.usernameToUserId = new Map(); // username -> userId mapping for O(1) notification targeting
    this.userSessions = new Map(); // userId -> session metadata
    this.connectionAttempts = new Map(); // userId -> { count, lastAttempt, blocked }

    // Rate limiting maps
    this.eventRateLimits = new Map(); // socketId -> Map<eventName, { count, resetTime }>
    this.handshakeTimeouts = new Map(); // socketId -> timeoutId

    // Configuration constants
    this.RATE_LIMIT_WINDOW = 60000; // 1 minute
    this.RATE_LIMIT_MAX_EVENTS = 100; // Max events per window
    this.HANDSHAKE_TIMEOUT = 10000; // 10 seconds
    this.MAX_CONNECTION_ATTEMPTS = 5;
    this.CONNECTION_BLOCK_DURATION = 300000; // 5 minutes
    this.CLEANUP_INTERVAL = 30000; // 30 seconds
    this.MAX_STALE_AGE = 300000; // 5 minutes

    // Cleanup interval reference
    this.cleanupInterval = null;

    // Initialize periodic cleanup
    this.initializeCleanup();
  }

  /**
   * Add a new socket connection for a user
   */
  addConnection(socket, user) {
    try {
      console.log(
        `[ConnectionManager] 📝 Adding connection for user ${user.username} (${user.id}) with socket ${socket.id}`
      );

      // Handle duplicate connections
      if (this.connectedUsers.has(user.id)) {
        const existingSockets = this.connectedUsers.get(user.id);
        logger.info(
          `User ${user.username} has ${existingSockets.size} existing connections`
        );

        // Check for potential duplicate socket IDs (shouldn't happen but safety check)
        for (const existingSocket of existingSockets) {
          if (existingSocket.socketId === socket.id) {
            logger.warn(
              `Duplicate socket ID detected for user ${user.username}`
            );
            return false;
          }
        }
      } else {
        this.connectedUsers.set(user.id, new Set());
      }

      // Create socket info with optimized data structure
      const socketInfo = {
        socketId: socket.id,
        user: {
          id: user.id,
          username: user.username,
          name: user.name,
          role: user.role,
        },
        connectedAt: new Date().toISOString(),
        loginAt: user.lastLoginAt || new Date().toISOString(),
        address: socket.handshake.address,
      };

      // Add to tracking maps
      this.connectedUsers.get(user.id).add(socketInfo);
      this.socketToUser.set(socket.id, user.id);
      this.usernameToUserId.set(user.username, user.id);

      console.log(`[ConnectionManager] 📝 Socket mapping created:`, {
        socketId: socket.id,
        userId: user.id,
        username: user.username,
        socketToUserSize: this.socketToUser.size,
        connectedUsersSize: this.connectedUsers.size,
        socketInMap: this.socketToUser.has(socket.id),
      });

      // Update user session
      this.userSessions.set(user.id, {
        lastActivity: new Date().toISOString(),
        socketCount: this.connectedUsers.get(user.id).size,
        userAgent: socket.handshake.headers["user-agent"],
      });

      logger.debug(`Added connection for user ${user.username} (${socket.id})`);
      return true;
    } catch (error) {
      logger.error(
        `Error adding connection for user ${user.username}: ${error.message}`
      );
      return false;
    }
  }

  /**
   * Remove a socket connection with proper synchronization
   */
  removeConnection(socketId, userId = null) {
    try {
      console.log(
        `[ConnectionManager] 🧹 Cleaning up connection for socket ${socketId}`
      );

      // Get userId if not provided
      const actualUserId = userId || this.socketToUser.get(socketId);

      // Remove from socket-to-user mapping first
      const wasInMap = this.socketToUser.delete(socketId);
      console.log(
        `[ConnectionManager] 🧹 Socket ${socketId} removed from mapping: ${wasInMap}`
      );

      // Clean up rate limiting data
      this.eventRateLimits.delete(socketId);

      // Clean up handshake timeout
      if (this.handshakeTimeouts.has(socketId)) {
        clearTimeout(this.handshakeTimeouts.get(socketId));
        this.handshakeTimeouts.delete(socketId);
      }

      // Remove socket from user's socket set with proper validation
      if (actualUserId && this.connectedUsers.has(actualUserId)) {
        const userSockets = this.connectedUsers.get(actualUserId);
        let removedSocket = null;

        // Find and remove the specific socket
        for (const socketInfo of userSockets) {
          if (socketInfo.socketId === socketId) {
            userSockets.delete(socketInfo);
            removedSocket = socketInfo;
            break;
          }
        }

        console.log(
          `[ConnectionManager] 🧹 Socket removed from user ${actualUserId}: ${!!removedSocket}, remaining: ${
            userSockets.size
          }`
        );

        // If user has no more sockets, remove them entirely
        if (userSockets.size === 0) {
          this.connectedUsers.delete(actualUserId);
          this.userSessions.delete(actualUserId);

          // Remove username mapping when user fully disconnects
          for (const [
            username,
            mappedUserId,
          ] of this.usernameToUserId.entries()) {
            if (mappedUserId === actualUserId) {
              this.usernameToUserId.delete(username);
              console.log(
                `[ConnectionManager] 🧹 Username mapping removed: ${username}`
              );
              break;
            }
          }

          console.log(
            `[ConnectionManager] 🧹 User ${actualUserId} fully disconnected`
          );
        }
      }

      logger.debug(
        `Cleaned up data for socket ${socketId}, user ${actualUserId}`
      );
      return actualUserId;
    } catch (error) {
      logger.error(`Error during cleanup for socket ${socketId}:`, error);
      return null;
    }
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
      now - attempts.lastAttempt < this.CONNECTION_BLOCK_DURATION
    ) {
      return false;
    }

    // Reset if block duration has passed
    if (
      attempts.blocked &&
      now - attempts.lastAttempt >= this.CONNECTION_BLOCK_DURATION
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

      if (attempts.count > this.MAX_CONNECTION_ATTEMPTS) {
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
   * Reset connection attempts for a user after successful authentication
   */
  resetConnectionAttempts(userId) {
    if (this.connectionAttempts.has(userId)) {
      this.connectionAttempts.delete(userId);
      logger.debug(`Reset connection attempts for user ${userId}`);
    }
  }

  /**
   * Rate limiting check
   */
  checkRateLimit(socketId, eventName) {
    const now = Date.now();

    if (!this.eventRateLimits.has(socketId)) {
      this.eventRateLimits.set(socketId, new Map());
    }

    const socketLimits = this.eventRateLimits.get(socketId);

    if (!socketLimits.has(eventName)) {
      socketLimits.set(eventName, {
        count: 1,
        resetTime: now + this.RATE_LIMIT_WINDOW,
      });
      return true;
    }

    const limit = socketLimits.get(eventName);

    if (now > limit.resetTime) {
      // Reset the limit
      limit.count = 1;
      limit.resetTime = now + this.RATE_LIMIT_WINDOW;
      return true;
    }

    if (limit.count >= this.RATE_LIMIT_MAX_EVENTS) {
      return false;
    }

    limit.count++;
    return true;
  }

  /**
   * Set handshake timeout for a socket
   */
  setHandshakeTimeout(socketId, callback) {
    const timeout = setTimeout(() => {
      if (this.handshakeTimeouts.has(socketId)) {
        logger.warn(`Handshake timeout for socket ${socketId}`);
        callback();
      }
    }, this.HANDSHAKE_TIMEOUT);

    this.handshakeTimeouts.set(socketId, timeout);
  }

  /**
   * Clear handshake timeout for a socket
   */
  clearHandshakeTimeout(socketId) {
    if (this.handshakeTimeouts.has(socketId)) {
      console.log(
        `[ConnectionManager] ⏰ Clearing handshake timeout for ${socketId}`
      );
      clearTimeout(this.handshakeTimeouts.get(socketId));
      this.handshakeTimeouts.delete(socketId);
    }
  }

  /**
   * Check if a socket exists in the connection manager
   */
  hasSocket(socketId) {
    return this.socketToUser.has(socketId);
  }

  /**
   * Check if a handshake timeout exists for a socket
   */
  hasHandshakeTimeout(socketId) {
    return this.handshakeTimeouts.has(socketId);
  }

  /**
   * Get optimized online users list
   */
  getOnlineUsersList() {
    const onlineUsers = [];
    const seenUsers = new Set();

    for (const [userId, socketSet] of this.connectedUsers.entries()) {
      if (socketSet.size > 0 && !seenUsers.has(userId)) {
        // Get the most recent socket info for this user
        const mostRecentSocket = Array.from(socketSet).sort(
          (a, b) => new Date(b.connectedAt) - new Date(a.connectedAt)
        )[0];

        // Include top-level fields for backward compatibility
        onlineUsers.push({
          ...mostRecentSocket,
          // Top-level fields for backward compatibility
          userId: mostRecentSocket.user.id,
          username: mostRecentSocket.user.username,
          name: mostRecentSocket.user.name,
          socketCount: socketSet.size, // Add socket count for debugging
        });
        seenUsers.add(userId);
      }
    }

    return onlineUsers;
  }

  /**
   * Update a socket info entry by socketId
   * Allows enriching with fields like location
   */
  updateSocketInfo(socketId, partial) {
    try {
      for (const socketSet of this.connectedUsers.values()) {
        for (const socketInfo of socketSet) {
          if (socketInfo.socketId === socketId) {
            Object.assign(socketInfo, partial);
            // Also update session metadata if relevant
            const userId = socketInfo.user?.id;
            if (userId && this.userSessions.has(userId)) {
              const session = this.userSessions.get(userId);
              session.lastActivity = new Date().toISOString();
            }
            return true;
          }
        }
      }
      return false;
    } catch (error) {
      logger.error(`updateSocketInfo error for ${socketId}: ${error.message}`);
      return false;
    }
  }

  /**
   * Convenience: set location string for a socket
   */
  setLocation(socketId, location) {
    return this.updateSocketInfo(socketId, { location });
  }

  /**
   * Find user sockets by user ID
   */
  findUserSockets(userId, socketInstance) {
    try {
      const userSockets = this.connectedUsers.get(userId);
      if (!userSockets || !socketInstance) {
        return [];
      }

      // Resolve actual socket instances using socketId
      return Array.from(userSockets)
        .map((socketInfo) =>
          socketInstance.sockets.sockets.get(socketInfo.socketId)
        )
        .filter((socket) => socket !== undefined); // Filter out any undefined sockets
    } catch (error) {
      logger.error(
        `Error finding user sockets for user ${userId}: ${error.message}`
      );
      return [];
    }
  }

  /**
   * Check if user is connected
   */
  isUserConnected(userId) {
    try {
      return (
        this.connectedUsers.has(userId) &&
        this.connectedUsers.get(userId).size > 0
      );
    } catch (error) {
      logger.error(
        `Error checking if user ${userId} is connected: ${error.message}`
      );
      return false;
    }
  }

  /**
   * Get all connected user IDs
   */
  getConnectedUserIds() {
    try {
      return Array.from(this.connectedUsers.keys());
    } catch (error) {
      logger.error(`Error getting connected user IDs: ${error.message}`);
      return [];
    }
  }

  /**
   * Get user ID by username (O(1) lookup)
   */
  getUserIdByUsername(username) {
    return this.usernameToUserId.get(username);
  }

  /**
   * Get connection statistics
   */
  getConnectionStats() {
    try {
      const stats = {
        totalConnectedUsers: this.connectedUsers.size,
        totalSockets: this.socketToUser.size,
        userSessions: this.userSessions.size,
        activeRateLimits: this.eventRateLimits.size,
        blockedUsers: Array.from(this.connectionAttempts.values()).filter(
          (a) => a.blocked
        ).length,
        timestamp: new Date().toISOString(),
      };

      return stats;
    } catch (error) {
      logger.error(`Error getting connection stats: ${error.message}`);
      return null;
    }
  }

  /**
   * Update user session activity
   */
  updateUserActivity(userId) {
    if (this.userSessions.has(userId)) {
      const session = this.userSessions.get(userId);
      session.lastActivity = new Date().toISOString();
    }
  }

  /**
   * Periodic cleanup for memory leak prevention
   */
  performPeriodicCleanup() {
    const now = Date.now();
    let cleanedCount = 0;

    try {
      // Clean up stale rate limit entries
      for (const [socketId, socketLimits] of this.eventRateLimits.entries()) {
        for (const [eventName, limit] of socketLimits.entries()) {
          if (now > limit.resetTime + this.RATE_LIMIT_WINDOW) {
            socketLimits.delete(eventName);
            cleanedCount++;
          }
        }

        if (socketLimits.size === 0) {
          this.eventRateLimits.delete(socketId);
          cleanedCount++;
        }
      }

      // Clean up stale connection attempts
      for (const [userId, attempts] of this.connectionAttempts.entries()) {
        if (now - attempts.lastAttempt > this.CONNECTION_BLOCK_DURATION * 2) {
          this.connectionAttempts.delete(userId);
          cleanedCount++;
        }
      }

      // Clean up stale handshake timeouts
      for (const [socketId, timeoutId] of this.handshakeTimeouts.entries()) {
        if (!this.socketToUser.has(socketId)) {
          clearTimeout(timeoutId);
          this.handshakeTimeouts.delete(socketId);
          cleanedCount++;
        }
      }

      if (cleanedCount > 0) {
        logger.debug(`Periodic cleanup removed ${cleanedCount} stale entries`);
      }
    } catch (error) {
      logger.error("Error during periodic cleanup:", error);
    }
  }

  /**
   * Initialize periodic cleanup
   */
  initializeCleanup() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }

    this.cleanupInterval = setInterval(() => {
      this.performPeriodicCleanup();
    }, this.CLEANUP_INTERVAL);

    logger.info("Initialized periodic cleanup for connection manager");
  }

  /**
   * Graceful shutdown
   */
  shutdown() {
    try {
      logger.info("Shutting down connection manager...");

      // Clear cleanup interval
      if (this.cleanupInterval) {
        clearInterval(this.cleanupInterval);
        this.cleanupInterval = null;
      }

      // Clear all timeouts
      for (const [socketId, timeoutId] of this.handshakeTimeouts.entries()) {
        clearTimeout(timeoutId);
      }

      // Clear all maps
      this.connectedUsers.clear();
      this.socketToUser.clear();
      this.usernameToUserId.clear();
      this.userSessions.clear();
      this.connectionAttempts.clear();
      this.eventRateLimits.clear();
      this.handshakeTimeouts.clear();

      logger.info("Connection manager shutdown completed");
    } catch (error) {
      logger.error(
        `Error during connection manager shutdown: ${error.message}`
      );
    }
  }
}

// Export the class for testing or custom instances
export default ConnectionManager;
