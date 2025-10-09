/**
 * Simplified Socket.IO Event Handlers
 *
 * Direct event handlers without complex registration system
 * Clear separation of concerns and easy to maintain
 */

import { Server, Socket } from "socket.io";
import logger from "../config/logger.js";
import { SOCKET_EVENTS } from "../shared/socket-events.js";
import { SessionService } from "../services/sessionService.js";

// Type definitions
type AuthenticatedSocket = Socket & {
  user?: {
    id: string;
    username: string;
    name: string;
    role: string;
    kd_kanwil?: any;
    kd_kppn?: any;
    status?: string;
  };
  userId?: string;
};

type ConnectedUser = {
  socketId: string;
  user: {
    id: string;
    username: string;
    name: string;
    role: string;
  };
  connectedAt: string;
  loginAt?: string;
  location?: string;
};

// Connected users tracking - Map by userId to prevent duplicates
// Each user can have multiple sockets (multiple tabs), but we only show them once
const connectedUsers = new Map<string, ConnectedUser>();
const userSockets = new Map<string, Set<string>>(); // userId -> Set of socketIds

/**
 * Handle new socket connection
 */
function handleConnection(socket: AuthenticatedSocket) {
  const user = socket.user!;

  logger.info(`User connected: ${user.username} (${socket.id})`);

  // Track socket for this user
  if (!userSockets.has(user.id)) {
    userSockets.set(user.id, new Set());
  }
  userSockets.get(user.id)!.add(socket.id);

  // Add to connected users with nested user structure (only if not already present)
  if (!connectedUsers.has(user.id)) {
    connectedUsers.set(user.id, {
      socketId: socket.id, // Use first socket ID
      user: {
        id: user.id,
        username: user.username,
        name: user.name,
        role: user.role,
      },
      connectedAt: new Date().toISOString(),
      loginAt: new Date().toISOString(),
      location: undefined, // Can be populated from session data if available
    });
  }

  // Join user-specific rooms
  joinUserRooms(socket, user);

  // Update session activity
  updateSessionActivity(user.id);

  // Track socket connection
  trackSocketConnection(user.id, socket.id);

  // Setup event listeners for this socket
  setupSocketEventListeners(socket, user);

  // Broadcast updated online users
  broadcastOnlineUsers((socket as any).server);

  // Send connection acknowledgment
  socket.emit(SOCKET_EVENTS.SERVER_READY, {
    timestamp: Date.now(),
    serverId: socket.id,
    userId: user.id,
    handlersSetup: true
  });

  logger.debug(`Connection setup completed for ${user.username} (${socket.id})`);
}

/**
 * Setup rooms for user based on their profile
 */
async function joinUserRooms(socket: AuthenticatedSocket, user: any) {
  try {
    await socket.join(`user:${user.id}`);
    await socket.join(`role:${user.role}`);

    if (user.kd_kanwil) {
      await socket.join(`kanwil:${user.kd_kanwil}`);
    }

    if (user.kd_kppn) {
      await socket.join(`kppn:${user.kd_kppn}`);
    }

    await socket.join("channel:dashboard");

    logger.debug(`${user.username} joined rooms: user:${user.id}, role:${user.role}`);
  } catch (error) {
    logger.error(`Error joining rooms for ${user.username}:`, error);
  }
}

/**
 * Update session activity
 */
async function updateSessionActivity(userId: string) {
  try {
    await SessionService.updateSessionActivityByUser(userId);
  } catch (error) {
    logger.debug(`Failed to update session activity:`, error);
  }
}

/**
 * Track socket connection
 */
async function trackSocketConnection(userId: string, socketId: string) {
  try {
    await SessionService.trackSocketConnectionByUser(userId, socketId);
  } catch (error) {
    logger.debug(`Failed to track socket connection:`, error);
  }
}

/**
 * Setup event listeners for individual socket
 */
function setupSocketEventListeners(socket: AuthenticatedSocket, user: any) {
  // Handle handshake request
  socket.on(SOCKET_EVENTS.HANDSHAKE_REQUEST, (data) => {
    handleHandshakeRequest(socket, user, data);
  });

  // Handle ping/pong for connection health
  socket.on(SOCKET_EVENTS.PING, async (callback) => {
    await handlePing(socket, user, callback);
  });

  // Handle session refresh
  socket.on("session:refresh", async (callback) => {
    await handleSessionRefresh(socket, user, callback);
  });

  // Handle get online users request
  socket.on(SOCKET_EVENTS.USERS_GET_ONLINE, async () => {
    await handleGetOnlineUsers(socket, user);
  });

  // Handle conversation join
  socket.on(SOCKET_EVENTS.CONVERSATION_JOIN, (data) => {
    handleConversationJoin(socket, user, data);
  });

  // Handle conversation leave
  socket.on(SOCKET_EVENTS.CONVERSATION_LEAVE, (data) => {
    handleConversationLeave(socket, user, data);
  });

  // Handle message send
  socket.on(SOCKET_EVENTS.MESSAGE_SEND, (data) => {
    handleMessageSend(socket, user, data);
  });

  // Handle message read
  socket.on(SOCKET_EVENTS.MESSAGE_READ, (data) => {
    handleMessageRead(socket, user, data);
  });

  // Handle typing indicators
  socket.on(SOCKET_EVENTS.TYPING_START, (data) => {
    handleTypingStart(socket, user, data);
  });

  socket.on(SOCKET_EVENTS.TYPING_STOP, (data) => {
    handleTypingStop(socket, user, data);
  });

  // Handle disconnect
  socket.on("disconnect", (reason) => {
    handleDisconnect(socket, user, reason);
  });

  // Handle errors
  socket.on("error", (error) => {
    logger.error(`Socket error for ${user.username} (${socket.id}):`, error);
  });
}

/**
 * Handle handshake request
 */
function handleHandshakeRequest(socket: AuthenticatedSocket, user: any, data: any) {
  try {
    logger.debug(`Handshake request from ${user.username} (${socket.id})`);

    // Validate input
    if (!data || typeof data !== 'object') {
      socket.emit(SOCKET_EVENTS.HANDSHAKE_RESPONSE, {
        success: false,
        error: { code: "INVALID_INPUT", message: "Invalid input" },
        timestamp: new Date().toISOString(),
      });
      return;
    }

    // Send success response
    socket.emit(SOCKET_EVENTS.HANDSHAKE_RESPONSE, {
      success: true,
      data: {
        serverId: socket.id,
        userId: user.id,
        username: user.username,
        serverTime: new Date().toISOString(),
      },
      message: "Socket ready for messaging",
      timestamp: new Date().toISOString(),
    });

    logger.info(`Handshake successful for ${user.username}`);
  } catch (error) {
    logger.error(`Handshake error for ${user.username}:`, error);
    socket.emit(SOCKET_EVENTS.HANDSHAKE_RESPONSE, {
      success: false,
      error: { code: "HANDSHAKE_ERROR", message: "Handshake failed" },
      timestamp: new Date().toISOString(),
    });
  }
}

/**
 * Handle ping for connection health
 */
async function handlePing(socket: AuthenticatedSocket, user: any, callback?: Function) {
  try {
    // Update session activity on heartbeat
    await updateSessionActivity(user.id);

    const response = {
      success: true,
      data: { timestamp: new Date().toISOString(), message: "pong" },
      timestamp: new Date().toISOString(),
    };

    if (typeof callback === "function") {
      callback(response);
    } else {
      socket.emit(SOCKET_EVENTS.PONG, response);
    }

    logger.debug(`Heartbeat received from ${user.username} (${socket.id})`);
  } catch (error) {
    logger.error(`Error handling heartbeat for ${user.username}:`, error);
    const errorResponse = {
      success: false,
      error: { code: "HEARTBEAT_ERROR", message: "Failed to process heartbeat" },
      timestamp: new Date().toISOString(),
    };

    if (typeof callback === "function") {
      callback(errorResponse);
    } else {
      socket.emit("error", errorResponse);
    }
  }
}

/**
 * Handle session refresh
 */
async function handleSessionRefresh(socket: AuthenticatedSocket, user: any, callback?: Function) {
  try {
    await updateSessionActivity(user.id);

    const sessionInfo = {
      userId: user.id,
      username: user.username,
      lastActivity: new Date().toISOString(),
      socketId: socket.id,
    };

    const response = {
      success: true,
      data: sessionInfo,
      message: "Session refreshed",
      timestamp: new Date().toISOString(),
    };

    if (typeof callback === "function") {
      callback(response);
    } else {
      socket.emit("session:refreshed", response);
    }

    logger.debug(`Session refreshed for ${user.username} (${socket.id})`);
  } catch (error) {
    logger.error(`Error refreshing session for ${user.username}:`, error);
    const errorResponse = {
      success: false,
      error: { code: "SESSION_REFRESH_ERROR", message: "Failed to refresh session" },
      timestamp: new Date().toISOString(),
    };

    if (typeof callback === "function") {
      callback(errorResponse);
    } else {
      socket.emit("error", errorResponse);
    }
  }
}

/**
 * Handle get online users request
 */
async function handleGetOnlineUsers(socket: AuthenticatedSocket, user: any) {
  try {
    await updateSessionActivity(user.id);

    const onlineUsers = Array.from(connectedUsers.values());
    socket.emit(SOCKET_EVENTS.USERS_ONLINE, {
      success: true,
      data: { users: onlineUsers },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    logger.error(`Error getting online users for ${user.username}:`, error);
    socket.emit("error", {
      success: false,
      error: { code: "GET_USERS_ERROR", message: "Failed to get online users" },
      timestamp: new Date().toISOString(),
    });
  }
}

/**
 * Handle conversation join
 */
function handleConversationJoin(socket: AuthenticatedSocket, user: any, data: any) {
  try {
    if (!data?.conversationId || typeof data.conversationId !== 'string') {
      socket.emit(SOCKET_EVENTS.CONVERSATION_ERROR, {
        success: false,
        error: { code: "INVALID_INPUT", message: "Conversation ID required" },
        timestamp: new Date().toISOString(),
      });
      return;
    }

    socket.join(data.conversationId);
    socket.emit(SOCKET_EVENTS.CONVERSATION_JOINED, {
      success: true,
      data: { conversationId: data.conversationId },
      message: "Joined conversation",
      timestamp: new Date().toISOString(),
    });

    logger.debug(`${user.username} joined conversation: ${data.conversationId}`);
  } catch (error) {
    logger.error(`Error joining conversation for ${user.username}:`, error);
    socket.emit(SOCKET_EVENTS.CONVERSATION_ERROR, {
      success: false,
      error: { code: "JOIN_ERROR", message: "Failed to join conversation" },
      timestamp: new Date().toISOString(),
    });
  }
}

/**
 * Handle conversation leave
 */
function handleConversationLeave(socket: AuthenticatedSocket, user: any, data: any) {
  try {
    if (!data?.conversationId || typeof data.conversationId !== 'string') {
      return;
    }

    socket.leave(data.conversationId);
    socket.emit(SOCKET_EVENTS.CONVERSATION_LEFT, {
      success: true,
      data: { conversationId: data.conversationId },
      message: "Left conversation",
      timestamp: new Date().toISOString(),
    });

    logger.debug(`${user.username} left conversation: ${data.conversationId}`);
  } catch (error) {
    logger.error(`Error leaving conversation for ${user.username}:`, error);
  }
}

/**
 * Handle message send
 */
function handleMessageSend(socket: AuthenticatedSocket, user: any, data: any) {
  try {
    // Basic validation
    if (!data?.recipientId || !data?.content || typeof data.content !== 'string') {
      socket.emit(SOCKET_EVENTS.MESSAGE_ERROR, {
        success: false,
        error: { code: "INVALID_MESSAGE", message: "Invalid message data" },
        timestamp: new Date().toISOString(),
      });
      return;
    }

    // This would typically integrate with your messaging service
    // For now, just acknowledge and broadcast to recipient
    const messageData = {
      id: `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      conversation_id: data.conversationId || `conv_${user.id}_${data.recipientId}`,
      sender_id: user.id,
      recipient_id: data.recipientId,
      content: data.content.trim(),
      type: data.type || "text",
      created_at: new Date().toISOString(),
      sender: {
        id: user.id,
        username: user.username,
        name: user.name,
      },
    };

    // Send to recipient if online
    socket.to(`user:${data.recipientId}`).emit(SOCKET_EVENTS.MESSAGE_NEW, {
      message: messageData,
      conversationId: messageData.conversation_id,
    });

    // Acknowledge to sender
    socket.emit(SOCKET_EVENTS.MESSAGE_SENT, {
      success: true,
      data: {
        message: messageData,
        conversationId: messageData.conversation_id,
        isNewConversation: !data.conversationId,
        deliveryId: messageData.id,
      },
      message: "Message sent",
      timestamp: new Date().toISOString(),
    });

    logger.debug(`Message sent from ${user.username} to ${data.recipientId}`);
  } catch (error) {
    logger.error(`Error sending message for ${user.username}:`, error);
    socket.emit(SOCKET_EVENTS.MESSAGE_ERROR, {
      success: false,
      error: { code: "SEND_ERROR", message: "Failed to send message" },
      timestamp: new Date().toISOString(),
    });
  }
}

/**
 * Handle message read
 */
function handleMessageRead(socket: AuthenticatedSocket, user: any, data: any) {
  try {
    if (!data?.messageId || !data?.conversationId) {
      return;
    }

    // Notify other participants in conversation
    socket.to(data.conversationId).emit(SOCKET_EVENTS.MESSAGE_READ, {
      messageId: data.messageId,
      conversationId: data.conversationId,
      userId: user.id,
      readAt: new Date().toISOString(),
    });

    logger.debug(`Message read by ${user.username}: ${data.messageId}`);
  } catch (error) {
    logger.error(`Error marking message read for ${user.username}:`, error);
  }
}

/**
 * Handle typing start
 */
function handleTypingStart(socket: AuthenticatedSocket, user: any, data: any) {
  try {
    const conversationId = data.conversationId || data.recipientId;
    if (!conversationId) return;

    socket.to(conversationId).emit(SOCKET_EVENTS.TYPING_USER, {
      userId: user.id,
      username: user.username,
      conversationId,
      isTyping: true,
    });

    logger.debug(`${user.username} started typing in ${conversationId}`);
  } catch (error) {
    logger.error(`Error handling typing start for ${user.username}:`, error);
  }
}

/**
 * Handle typing stop
 */
function handleTypingStop(socket: AuthenticatedSocket, user: any, data: any) {
  try {
    const conversationId = data.conversationId || data.recipientId;
    if (!conversationId) return;

    socket.to(conversationId).emit(SOCKET_EVENTS.TYPING_USER, {
      userId: user.id,
      username: user.username,
      conversationId,
      isTyping: false,
    });

    logger.debug(`${user.username} stopped typing in ${conversationId}`);
  } catch (error) {
    logger.error(`Error handling typing stop for ${user.username}:`, error);
  }
}

/**
 * Handle socket disconnect
 */
async function handleDisconnect(socket: AuthenticatedSocket, user: any, reason: string) {
  try {
    logger.info(`User disconnected: ${user.username} (${socket.id}), reason: ${reason}`);

    // Remove this socket from user's socket set
    const sockets = userSockets.get(user.id);
    if (sockets) {
      sockets.delete(socket.id);
      
      // If user has no more sockets, remove from connected users
      if (sockets.size === 0) {
        userSockets.delete(user.id);
        connectedUsers.delete(user.id);
        
        // Track socket disconnection only when last socket disconnects
        try {
          await SessionService.trackSocketDisconnectionByUser(user.id);
        } catch (error) {
          logger.warn(`Failed to track socket disconnection:`, error);
        }
      }
    }

    // Update session activity (final update)
    await updateSessionActivity(user.id);

    // Broadcast updated online users
    broadcastOnlineUsers((socket as any).server);

    logger.debug(`Cleanup completed for ${user.username} (${socket.id})`);
  } catch (error) {
    logger.error(`Error during socket disconnect cleanup:`, error);
  }
}

/**
 * Broadcast online users to all connected clients
 */
function broadcastOnlineUsers(io: Server) {
  try {
    const onlineUsers = Array.from(connectedUsers.values());
    io.emit(SOCKET_EVENTS.USERS_ONLINE, {
      success: true,
      data: { users: onlineUsers },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    logger.error("Error broadcasting online users:", error);
  }
}

/**
 * Setup all socket handlers
 */
export function setupSocketHandlers(io: Server) {
  logger.info("Setting up simplified socket handlers");

  io.on("connection", handleConnection);

  // Setup error handling
  io.on("error", (error) => {
    logger.error(`Socket.IO server error:`, error);
  });

  io.engine.on("connection_error", (err: any) => {
    logger.error("Socket.IO connection error:", {
      message: err.message,
      description: err.description,
      context: err.context,
      type: err.type,
    });
  });

  logger.info("Socket handlers configured successfully");
}

/**
 * Get connection statistics
 */
export function getConnectionStats() {
  return {
    totalConnections: connectedUsers.size,
    connectedUsers: Array.from(connectedUsers.values()),
  };
}

/**
 * Check if user is connected
 */
export function isUserConnected(userId: string): boolean {
  for (const connectedUser of connectedUsers.values()) {
    if (connectedUser.user.id === userId) return true;
  }
  return false;
}

/**
 * Find user sockets
 */
export function findUserSockets(userId: string, io: Server): Socket[] {
  const sockets: Socket[] = [];
  const socketIds = userSockets.get(userId);
  
  if (socketIds) {
    for (const socketId of socketIds) {
      const socket = io.sockets.sockets.get(socketId);
      if (socket) sockets.push(socket);
    }
  }
  
  return sockets;
}

/**
 * Send notification to specific users
 */
export function sendNotificationToUsers(notification: any, userIds: string[], io: Server) {
  try {
    if (!Array.isArray(userIds)) {
      logger.error("sendNotificationToUsers: Invalid userIds parameter");
      return;
    }

    const notificationData = {
      success: true,
      data: notification,
      timestamp: new Date().toISOString(),
    };

    userIds.forEach((userId) => {
      if (isUserConnected(userId)) {
        io.to(`user:${userId}`).emit("notification:new", notification);
        io.to(`user:${userId}`).emit("notification:new:v2", notificationData);
      }
    });

    logger.debug(`Sent notification to ${userIds.length} users`);
  } catch (error) {
    logger.error(`Error sending notification to users:`, error);
  }
}

/**
 * Broadcast data update to specific rooms
 */
export function broadcastDataUpdate(io: Server, type: string, data: any, filter?: any) {
  try {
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

    const updateData = {
      success: true,
      data: {
        type,
        data,
        filter,
      },
      message: "Data update",
      timestamp: new Date().toISOString(),
    };

    io.to(targetRoom).emit("data:update", updateData);
    logger.debug(`Broadcasted data update of type ${type} to room ${targetRoom}`);
  } catch (error) {
    logger.error(`Error broadcasting data update:`, error);
  }
}