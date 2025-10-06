import logger from '../../config/logger.js';
import { Socket } from 'socket.io';

/**
 * User information interface
 */
interface UserInfo {
  id: string;
  username: string;
  name: string;
  role: string;
  lastLoginAt?: string;
}

/**
 * Socket information structure
 */
interface SocketInfo {
  socketId: string;
  user: {
    id: string;
    username: string;
    name: string;
    role: string;
  };
  connectedAt: string;
  loginAt: string;
  address: string;
  location?: string;
}

/**
 * User session metadata
 */
interface UserSession {
  lastActivity: string;
  socketCount: number;
  userAgent?: string;
}

/**
 * Connection attempt tracking
 */
interface ConnectionAttempts {
  count: number;
  lastAttempt: number;
  blocked: boolean;
}

/**
 * Rate limit tracking
 */
interface RateLimit {
  count: number;
  resetTime: number;
}

/**
 * Connection statistics
 */
interface ConnectionStats {
  totalConnectedUsers: number;
  totalSockets: number;
  userSessions: number;
  activeRateLimits: number;
  blockedUsers: number;
  timestamp: string;
}

/**
 * Online user information
 */
interface OnlineUser extends SocketInfo {
  userId: string;
  username: string;
  name: string;
  socketCount: number;
}

/**
 * Socket instance interface (for Socket.IO)
 */
interface SocketInstance {
  sockets: {
    sockets: Map<string, Socket>;
  };
}

/**
 * ConnectionManager - Centralized connection state management for Socket.IO
 *
 * This class manages all connection tracking, user sessions, rate limiting,
 * and cleanup operations for the socket system.
 */
export class ConnectionManager {
  // Enhanced connection tracking with proper memory management
  private connectedUsers: Map<string, Set<SocketInfo>>; // userId -> Set of socket info objects
  private socketToUser: Map<string, string>; // socketId -> userId mapping for quick cleanup
  private usernameToUserId: Map<string, string>; // username -> userId mapping for O(1) notification targeting
  private userSessions: Map<string, UserSession>; // userId -> session metadata
  private connectionAttempts: Map<string, ConnectionAttempts>; // userId -> { count, lastAttempt, blocked }

  // Rate limiting maps
  private eventRateLimits: Map<string, Map<string, RateLimit>>; // socketId -> Map<eventName, { count, resetTime }>
  private handshakeTimeouts: Map<string, NodeJS.Timeout>; // socketId -> timeoutId

  // Configuration constants
  private readonly RATE_LIMIT_WINDOW: number = 60000; // 1 minute
  private readonly RATE_LIMIT_MAX_EVENTS: number = 100; // Max events per window
  private readonly HANDSHAKE_TIMEOUT: number = 10000; // 10 seconds
  private readonly MAX_CONNECTION_ATTEMPTS: number = 5;
  private readonly CONNECTION_BLOCK_DURATION: number = 300000; // 5 minutes
  private readonly CLEANUP_INTERVAL: number = 30000; // 30 seconds
  private readonly MAX_STALE_AGE: number = 300000; // 5 minutes

  // Cleanup interval reference
  private cleanupInterval: NodeJS.Timeout | null = null;

  // Socket.IO server instance for disconnecting sockets
  private io: SocketInstance | null = null;

  constructor(io?: SocketInstance) {
    this.connectedUsers = new Map();
    this.socketToUser = new Map();
    this.usernameToUserId = new Map();
    this.userSessions = new Map();
    this.connectionAttempts = new Map();
    this.eventRateLimits = new Map();
    this.handshakeTimeouts = new Map();
    this.io = io || null;

    // Initialize periodic cleanup
    this.initializeCleanup();
  }

  /**
   * Set the Socket.IO server instance
   * @param io - Socket.IO server instance
   */
  setIo(io: SocketInstance): void {
    this.io = io;
  }

  /**
   * Add a new socket connection for a user
   * @param socket - Socket instance
   * @param user - User information
   * @returns boolean - Success status
   */
  addConnection(socket: Socket, user: UserInfo): boolean {
    try {
      // Handle duplicate connections - enforce single session
      if (this.connectedUsers.has(user.id)) {
        const existingSockets = this.connectedUsers.get(user.id)!;
        logger.info(`User ${user.username} has ${existingSockets.size} existing connections - enforcing single session`);

        // Check for potential duplicate socket IDs (shouldn't happen but safety check)
        for (const existingSocket of existingSockets) {
          if (existingSocket.socketId === socket.id) {
            logger.warn(`Duplicate socket ID detected for user ${user.username}`);
            return false;
          }
        }

        // Disconnect all existing connections for this user (single session enforcement)
        for (const existingSocket of existingSockets) {
          const existingSocketInstance = this.io?.sockets.sockets.get(existingSocket.socketId);
          if (existingSocketInstance) {
            logger.info(`Disconnecting existing session for ${user.username} (${existingSocket.socketId})`);
            existingSocketInstance.emit('session:expired', {
              reason: 'LOGGED_IN_ELSEWHERE',
              message: 'You have been logged in from another device',
              displayMessage: 'Your session has been terminated because you logged in from another location'
            });
            existingSocketInstance.disconnect(true);
          }
        }

        // Clear the existing connections set
        this.connectedUsers.set(user.id, new Set());
      } else {
        this.connectedUsers.set(user.id, new Set());
      }

      // Create socket info with optimized data structure
      const socketInfo: SocketInfo = {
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
      this.connectedUsers.get(user.id)!.add(socketInfo);
      this.socketToUser.set(socket.id, user.id);
      this.usernameToUserId.set(user.username, user.id);

      // Update user session
      this.userSessions.set(user.id, {
        lastActivity: new Date().toISOString(),
        socketCount: this.connectedUsers.get(user.id)!.size,
        userAgent: socket.handshake.headers['user-agent'],
      });

      logger.debug(`Added connection for user ${user.username} (${socket.id})`);
      return true;
    } catch (error) {
      logger.error(`Error adding connection for user ${user.username}: ${(error as Error).message}`);
      return false;
    }
  }

  /**
   * Remove a socket connection with proper synchronization
   * @param socketId - Socket ID to remove
   * @param userId - Optional user ID
   * @returns string|null - User ID of removed connection
   */
  removeConnection(socketId: string, userId: string | null = null): string | null {
    try {
      // Get userId if not provided
      const actualUserId = userId || this.socketToUser.get(socketId);

      // Remove from socket-to-user mapping first
      this.socketToUser.delete(socketId);

      // Clean up rate limiting data
      this.eventRateLimits.delete(socketId);

      // Clean up handshake timeout
      if (this.handshakeTimeouts.has(socketId)) {
        clearTimeout(this.handshakeTimeouts.get(socketId)!);
        this.handshakeTimeouts.delete(socketId);
      }

      // Remove socket from user's socket set with proper validation
      if (actualUserId && this.connectedUsers.has(actualUserId)) {
        const userSockets = this.connectedUsers.get(actualUserId)!;
        let removedSocket: SocketInfo | null = null;

        // Find and remove the specific socket
        for (const socketInfo of userSockets) {
          if (socketInfo.socketId === socketId) {
            userSockets.delete(socketInfo);
            removedSocket = socketInfo;
            break;
          }
        }

        // If user has no more sockets, remove them entirely
        if (userSockets.size === 0) {
          this.connectedUsers.delete(actualUserId);
          this.userSessions.delete(actualUserId);

          // Remove username mapping when user fully disconnects
          for (const [username, mappedUserId] of this.usernameToUserId.entries()) {
            if (mappedUserId === actualUserId) {
              this.usernameToUserId.delete(username);
              break;
            }
          }
        }
      }

      logger.debug(`Cleaned up data for socket ${socketId}, user ${actualUserId}`);
      return actualUserId || null;
    } catch (error) {
      logger.error(`Error during cleanup for socket ${socketId}:`, error);
      return null;
    }
  }

  /**
   * Check connection attempts and implement blocking
   * @param userId - User ID to check
   * @returns boolean - Whether connection is allowed
   */
  checkConnectionAttempts(userId: string): boolean {
    const now = Date.now();

    if (!this.connectionAttempts.has(userId)) {
      this.connectionAttempts.set(userId, {
        count: 1,
        lastAttempt: now,
        blocked: false,
      });
      return true;
    }

    const attempts = this.connectionAttempts.get(userId)!;

    // Check if user is currently blocked
    if (attempts.blocked && now - attempts.lastAttempt < this.CONNECTION_BLOCK_DURATION) {
      return false;
    }

    // Reset if block duration has passed
    if (attempts.blocked && now - attempts.lastAttempt >= this.CONNECTION_BLOCK_DURATION) {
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
   * Reset connection attempts for a user after successful authentication
   * @param userId - User ID to reset
   */
  resetConnectionAttempts(userId: string): void {
    if (this.connectionAttempts.has(userId)) {
      this.connectionAttempts.delete(userId);
      logger.debug(`Reset connection attempts for user ${userId}`);
    }
  }

  /**
   * Rate limiting check
   * @param socketId - Socket ID
   * @param eventName - Event name to check
   * @returns boolean - Whether event is allowed
   */
  checkRateLimit(socketId: string, eventName: string): boolean {
    const now = Date.now();

    if (!this.eventRateLimits.has(socketId)) {
      this.eventRateLimits.set(socketId, new Map());
    }

    const socketLimits = this.eventRateLimits.get(socketId)!;

    if (!socketLimits.has(eventName)) {
      socketLimits.set(eventName, {
        count: 1,
        resetTime: now + this.RATE_LIMIT_WINDOW,
      });
      return true;
    }

    const limit = socketLimits.get(eventName)!;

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
   * @param socketId - Socket ID
   * @param callback - Timeout callback function
   */
  setHandshakeTimeout(socketId: string, callback: () => void): void {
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
   * @param socketId - Socket ID
   */
  clearHandshakeTimeout(socketId: string): void {
    if (this.handshakeTimeouts.has(socketId)) {
      clearTimeout(this.handshakeTimeouts.get(socketId)!);
      this.handshakeTimeouts.delete(socketId);
    }
  }

  /**
   * Check if a socket exists in the connection manager
   * @param socketId - Socket ID to check
   * @returns boolean - Whether socket exists
   */
  hasSocket(socketId: string): boolean {
    return this.socketToUser.has(socketId);
  }

  /**
   * Check if a handshake timeout exists for a socket
   * @param socketId - Socket ID to check
   * @returns boolean - Whether timeout exists
   */
  hasHandshakeTimeout(socketId: string): boolean {
    return this.handshakeTimeouts.has(socketId);
  }

  /**
   * Get optimized online users list
   * @returns OnlineUser[] - List of online users
   */
  getOnlineUsersList(): OnlineUser[] {
    const onlineUsers: OnlineUser[] = [];
    const seenUsers = new Set<string>();

    for (const [userId, socketSet] of this.connectedUsers.entries()) {
      if (socketSet.size > 0 && !seenUsers.has(userId)) {
        // Get the most recent socket info for this user
        const mostRecentSocket = Array.from(socketSet).sort(
          (a, b) => new Date(b.connectedAt).getTime() - new Date(a.connectedAt).getTime()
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
   * @param socketId - Socket ID to update
   * @param partial - Partial data to update
   * @returns boolean - Success status
   */
  updateSocketInfo(socketId: string, partial: Partial<SocketInfo>): boolean {
    try {
      for (const socketSet of this.connectedUsers.values()) {
        for (const socketInfo of socketSet) {
          if (socketInfo.socketId === socketId) {
            Object.assign(socketInfo, partial);
            // Also update session metadata if relevant
            const userId = socketInfo.user?.id;
            if (userId && this.userSessions.has(userId)) {
              const session = this.userSessions.get(userId)!;
              session.lastActivity = new Date().toISOString();
            }
            return true;
          }
        }
      }
      return false;
    } catch (error) {
      logger.error(`updateSocketInfo error for ${socketId}: ${(error as Error).message}`);
      return false;
    }
  }

  /**
   * Convenience: set location string for a socket
   * @param socketId - Socket ID
   * @param location - Location string
   * @returns boolean - Success status
   */
  setLocation(socketId: string, location: string): boolean {
    return this.updateSocketInfo(socketId, { location });
  }

  /**
   * Find user sockets by user ID
   * @param userId - User ID
   * @param socketInstance - Socket instance
   * @returns Socket[] - Array of socket instances
   */
  findUserSockets(userId: string, socketInstance: SocketInstance): Socket[] {
    try {
      const userSockets = this.connectedUsers.get(userId);
      if (!userSockets || !socketInstance) {
        return [];
      }

      // Resolve actual socket instances using socketId
      return Array.from(userSockets)
        .map((socketInfo) => socketInstance.sockets.sockets.get(socketInfo.socketId))
        .filter((socket): socket is Socket => socket !== undefined); // Filter out any undefined sockets
    } catch (error) {
      logger.error(`Error finding user sockets for user ${userId}: ${(error as Error).message}`);
      return [];
    }
  }

  /**
   * Check if user is connected
   * @param userId - User ID to check
   * @returns boolean - Whether user is connected
   */
  isUserConnected(userId: string): boolean {
    try {
      return this.connectedUsers.has(userId) && this.connectedUsers.get(userId)!.size > 0;
    } catch (error) {
      logger.error(`Error checking if user ${userId} is connected: ${(error as Error).message}`);
      return false;
    }
  }

  /**
   * Get all connected user IDs
   * @returns string[] - Array of connected user IDs
   */
  getConnectedUserIds(): string[] {
    try {
      return Array.from(this.connectedUsers.keys());
    } catch (error) {
      logger.error(`Error getting connected user IDs: ${(error as Error).message}`);
      return [];
    }
  }

  /**
   * Get user ID by username (O(1) lookup)
   * @param username - Username to lookup
   * @returns string|undefined - User ID or undefined
   */
  getUserIdByUsername(username: string): string | undefined {
    return this.usernameToUserId.get(username);
  }

  /**
   * Get connection statistics
   * @returns ConnectionStats|null - Connection statistics or null on error
   */
  getConnectionStats(): ConnectionStats | null {
    try {
      const stats: ConnectionStats = {
        totalConnectedUsers: this.connectedUsers.size,
        totalSockets: this.socketToUser.size,
        userSessions: this.userSessions.size,
        activeRateLimits: this.eventRateLimits.size,
        blockedUsers: Array.from(this.connectionAttempts.values()).filter((a) => a.blocked).length,
        timestamp: new Date().toISOString(),
      };

      return stats;
    } catch (error) {
      logger.error(`Error getting connection stats: ${(error as Error).message}`);
      return null;
    }
  }

  /**
   * Update user session activity
   * @param userId - User ID to update
   */
  updateUserActivity(userId: string): void {
    if (this.userSessions.has(userId)) {
      const session = this.userSessions.get(userId)!;
      session.lastActivity = new Date().toISOString();
    }
  }

  /**
   * Periodic cleanup for memory leak prevention
   */
  performPeriodicCleanup(): void {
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
      logger.error('Error during periodic cleanup:', error);
    }
  }

  /**
   * Initialize periodic cleanup
   */
  private initializeCleanup(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }

    // In test environment, skip creating background intervals to avoid open handles in Jest
    if (process.env.NODE_ENV === 'test') {
      this.cleanupInterval = null;
    } else {
      this.cleanupInterval = setInterval(() => {
        this.performPeriodicCleanup();
      }, this.CLEANUP_INTERVAL);
    }

    logger.info('Initialized periodic cleanup for connection manager');
  }

  /**
   * Graceful shutdown
   */
  shutdown(): void {
    try {
      logger.info('Shutting down connection manager...');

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

      logger.info('Connection manager shutdown completed');
    } catch (error) {
      logger.error(`Error during connection manager shutdown: ${(error as Error).message}`);
    }
  }
}

// Export the class for testing or custom instances
export default ConnectionManager;

export {
  type UserInfo,
  type SocketInfo,
  type UserSession,
  type ConnectionAttempts,
  type RateLimit,
  type ConnectionStats,
  type OnlineUser,
  type SocketInstance,
};