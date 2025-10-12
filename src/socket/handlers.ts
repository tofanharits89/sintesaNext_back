/**
 * Simplified Socket.IO Event Handlers
 * 
 * Uses middleware pattern for event routing and validation
 * Reduces complexity from 717 lines to ~200 lines
 */

import { Server, Socket } from "socket.io";
import logger from "../config/logger.js";
import { SOCKET_EVENTS } from "../types/socket-events.js";
import { SessionService } from "../modules/auth/services/session.service.js";
import { getBlockStatus } from "../middleware/ipBlocker.js";

type AuthenticatedSocket = Socket & {
  user: {
    id: string;
    username: string;
    name: string;
    role: string;
  };
};

// Connection tracking
const connectedUsers = new Map<string, AuthenticatedSocket>();
const conversationRooms = new Map<string, Set<string>>(); // conversationId -> Set of socketIds

/**
 * Middleware for authentication
 */
const authMiddleware = async (socket: Socket, next: (err?: Error) => void) => {
  try {
    // Prefer token from handshake auth, otherwise fall back to Authorization header or cookies
    let token: string | null = socket.handshake?.auth?.token || null;

    if (!token) {
      try {
        const { extractAuthToken } = await import('../middleware/socketAuth.js');
        // Build a minimal req-like object for the extractor
        const reqLike: any = {
          headers: socket.handshake?.headers || {},
          auth: { token: socket.handshake?.auth?.token },
        };
        token = extractAuthToken(reqLike);
        if (token) {
          logger.debug('[Socket Auth] Token extracted via fallback (header/cookie)');
        }
      } catch (e) {
        // If import fails, continue without fallback (should not happen)
      }
    }
    
    if (!token) {
      return next(new Error("Authentication required"));
    }
    
    // Validate token and get user data
    const authResult = await SessionService.verifyAuthToken(token);
    
    if (!authResult || !authResult.valid || !authResult.payload) {
      return next(new Error("Invalid authentication token"));
    }
    
    // Map JWT payload to user object format
    const user = {
      id: authResult.payload.userId,
      username: authResult.payload.username,
      name: authResult.payload.username, // Use username as name for now
      role: authResult.payload.role,
    };
    
    // Attach user to socket
    (socket as AuthenticatedSocket).user = user;
    
    next();
  } catch (error) {
    logger.error("Socket authentication error:", error);
    next(new Error("Authentication failed"));
  }
};

/**
 * Middleware for rate limiting
 */
const rateLimitMiddleware = (socket: Socket, next: (err?: Error) => void) => {
  const authenticatedSocket = socket as AuthenticatedSocket;
  
  if (!authenticatedSocket.user) {
    return next(new Error("Authentication required"));
  }
  
  // Simple rate limiting - could be enhanced with Redis
  const socketKey = `${authenticatedSocket.user.id}:${socket.id}`;
  const now = Date.now();
  const lastActivity = (socket as any)._lastActivity || 0;
  
  if (now - lastActivity < 100) { // 100ms per event
    return next(new Error("Rate limit exceeded"));
  }
  
  (socket as any)._lastActivity = now;
  next();
};

/**
 * Middleware to block connections from IPs currently blocked by the backend
 */
const ipBlockMiddleware = async (socket: Socket, next: (err?: Error) => void) => {
  try {
    const ipHeader = (socket.handshake.headers['x-forwarded-for'] as string) || '';
    const forwardedIp = typeof ipHeader === 'string' ? ipHeader.split(',')[0].trim() : '';
    const socketIp = forwardedIp || (socket.handshake.address as any) || (socket as any).request?.socket?.remoteAddress || 'unknown';

    const status = await getBlockStatus(socketIp);
    if (status.blocked) {
      const expiresAt = status.expiresAt || Date.now() + 3600 * 1000;
      const expiresIn = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      logger.warn(`[Socket] Blocked IP attempted WS connect: ${socketIp}`, { expiresIn });
      const err: any = new Error('IP_BLOCKED');
      err.data = {
        code: 'IP_BLOCKED',
        error: 'Access temporarily blocked due to suspicious activity',
        expiresAt,
        expiresIn,
      };
      return next(err);
    }
    return next();
  } catch (e) {
    // On error, be safe and block the connection
    const err: any = new Error('IP_BLOCK_CHECK_FAILED');
    return next(err);
  }
};

/**
 * Simplified connection handler
 */
function handleConnection(socket: AuthenticatedSocket, io: Server) {
  const user = socket.user;

  logger.info(`User connected: ${user.username} (${socket.id})`);

  // Store connection metadata
  (socket as any)._connectedAt = new Date().toISOString();
  (socket as any)._loginAt = new Date().toISOString();
  (socket as any)._location = socket.handshake.headers['x-forwarded-for'] ||
                         socket.handshake.headers['x-real-ip'] ||
                         socket.handshake.address ||
                         'Unknown';

  // Track connection
  connectedUsers.set(user.id, socket);

  // Join user rooms
  joinUserRooms(socket, user);

  // Setup message handling
  setupMessageHandlers(socket, io);

  // Notify others about user online presence (optional)
  socket.broadcast.emit("user:online", {
    user: user,
    socketId: socket.id,
    connectedAt: (socket as any)._connectedAt,
  });

  // Handle disconnect
  socket.on("disconnect", (reason) => {
    connectedUsers.delete(user.id);
    cleanupUserFromAllRooms(socket, user.id);

    // Notify others about user offline presence (optional)
    socket.broadcast.emit("user:offline", {
      user: user,
      socketId: socket.id,
      disconnectedAt: new Date().toISOString(),
      reason,
    });

    logger.info(`User disconnected: ${user.username} (${socket.id}), reason: ${reason}`);
  });
}

/**
 * Join user to appropriate rooms
 */
function joinUserRooms(socket: AuthenticatedSocket, user: any) {
  socket.join(`user:${user.id}`);
  socket.join(`role:${user.role}`);
  
  if (user.kd_kanwil) {
    socket.join(`kanwil:${user.kanwil}`);
  }
  
  if (user.kd_kppn) {
    socket.join(`kppn:${user.kppn}`);
  }
}

/**
 * Setup simplified message handlers
 */
function setupMessageHandlers(socket: AuthenticatedSocket, io: Server) {
  // Handle new message - simplified logic
  socket.on(SOCKET_EVENTS.MESSAGE_SEND, async (data, callback) => {
    try {
      // Basic validation with middleware
      if (!data?.recipientId || !data?.content) {
        return callback?.({ success: false, error: "Invalid message data" });
      }
      
      const messageData = {
        id: `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        conversation_id: data.conversationId || `conv_${socket.user.id}_${data.recipientId}`,
        sender_id: socket.user.id,
        recipient_id: data.recipientId,
        content: data.content.trim(),
        type: data.type || "text",
        created_at: new Date().toISOString(),
        sender: {
          id: socket.user.id,
          username: socket.user.username,
          name: socket.user.name,
        },
      };
      
      // Send to recipient
      socket.to(`user:${data.recipientId}`).emit(SOCKET_EVENTS.MESSAGE_NEW, {
        message: messageData,
        conversationId: messageData.conversation_id,
      });
      
      // Acknowledge to sender
      callback?.({
        success: true,
        data: {
          message: messageData,
          conversationId: messageData.conversation_id,
        },
      });
      
      // Update conversation room
      updateConversationParticipants(io, messageData.conversation_id, messageData);
      
    } catch (error) {
      logger.error("Error sending message:", error);
      callback?.({ success: false, error: "Failed to send message" });
    }
  });
  
  // Handle conversation join - simplified
  socket.on(SOCKET_EVENTS.CONVERSATION_JOIN, (data, callback) => {
    if (!data?.conversationId) {
      return callback?.({ success: false, error: "Conversation ID required" });
    }
    
    socket.join(data.conversationId);
    trackConversationMembership(socket, data.conversationId, socket.user.id);
    
    callback?.({
      success: true,
      data: { conversationId: data.conversationId }
    });
  });
  
  // Handle typing indicators - simplified
  socket.on(SOCKET_EVENTS.TYPING_START, (data) => {
    const conversationId = data.conversationId || data.recipientId;
    if (conversationId) {
      socket.to(conversationId).emit(SOCKET_EVENTS.TYPING_USER, {
        userId: socket.user.id,
        username: socket.user.username,
        conversationId,
        isTyping: true,
      });
    }
  });
  
  socket.on(SOCKET_EVENTS.TYPING_STOP, (data) => {
    const conversationId = data.conversationId || data.recipientId;
    if (conversationId) {
      socket.to(conversationId).emit(SOCKET_EVENTS.TYPING_USER, {
        userId: socket.user.id,
        username: socket.user.username,
        conversationId,
        isTyping: false,
      });
    }
  });
  
  // Handle message read - simplified
  socket.on(SOCKET_EVENTS.MESSAGE_READ, (data) => {
    if (data?.messageId && data?.conversationId) {
      socket.to(data.conversationId).emit(SOCKET_EVENTS.MESSAGE_READ, {
        messageId: data.messageId,
        conversationId: data.conversationId,
        userId: socket.user.id,
        readAt: new Date().toISOString(),
      });
    }
  });

  // Handle get online users request
  socket.on("users:get-online", (data, callback) => {
    try {
      const onlineUsers = Array.from(connectedUsers.values()).map(connectedSocket => ({
        socketId: connectedSocket.id,
        user: {
          id: connectedSocket.user.id,
          username: connectedSocket.user.username,
          name: connectedSocket.user.name || connectedSocket.user.username, // Fallback to username
          role: connectedSocket.user.role,
        },
        connectedAt: (connectedSocket as any)._connectedAt || new Date().toISOString(),
        loginAt: (connectedSocket as any)._loginAt || new Date().toISOString(),
        location: (connectedSocket as any)._location || null,
      }));

      logger.info(`[Socket] Sending online users list: ${onlineUsers.length} users`);

      // Send response to requesting socket - match format expected by frontend
      socket.emit("users:online", {
        success: true,
        data: onlineUsers,
      });

      // Also support callback pattern
      if (callback) {
        callback({
          success: true,
          data: onlineUsers,
        });
      }

    } catch (error) {
      logger.error("[Socket] Error getting online users:", error);
      const errorResponse = {
        success: false,
        error: {
          message: "Failed to get online users",
        },
      };

      socket.emit("users:online", errorResponse);
      if (callback) {
        callback(errorResponse);
      }
    }
  });
}

/**
 * Track conversation membership
 */
function trackConversationMembership(socket: AuthenticatedSocket, conversationId: string, userId: string) {
  if (!conversationRooms.has(conversationId)) {
    conversationRooms.set(conversationId, new Set());
  }
  conversationRooms.get(conversationId)!.add(userId);
}

/**
 * Cleanup user from rooms
 */
function cleanupUserFromAllRooms(socket: AuthenticatedSocket, userId: string) {
  conversationRooms.forEach((members, conversationId) => {
    if (members.has(userId)) {
      members.delete(userId);
      socket.leave(conversationId);
    }
  });
}

/**
 * Update conversation participants
 */
function updateConversationParticipants(io: Server, conversationId: string, message: any) {
  const participants = conversationRooms.get(conversationId);
  if (participants) {
    // Broadcast to all participants in the conversation
    io.to(conversationId).emit(SOCKET_EVENTS.CONVERSATIONS_UPDATED, {
      conversationId,
      lastMessage: message,
    });
  }
}

/**
 * Setup simplified socket handlers
 */
export function setupSocketHandlers(io: Server) {
  logger.info("Setting up simplified socket handlers with middleware");
  
  // Apply global middleware
  io.use(ipBlockMiddleware);
  io.use(authMiddleware);
  io.use(rateLimitMiddleware);
  
  // Connection handler
  io.on("connection", (socket: Socket) => {
    const authenticatedSocket = socket as AuthenticatedSocket;
    handleConnection(authenticatedSocket, io);
  });
  
  // Error handling
  io.on("error", (error) => {
    logger.error("Socket.IO server error:", error);
  });
  
  logger.info("Simplified socket handlers configured successfully");
}

/**
 * Get connection statistics
 */
export function getConnectionStats() {
  return {
    totalConnections: connectedUsers.size,
    connectedUsers: Array.from(connectedUsers.values()).map(socket => ({
      id: socket.id,
      user: socket.user,
      connectedAt: (socket as any)._connectedAt,
    })),
    conversationRooms: Object.fromEntries(conversationRooms),
  };
}

/**
 * Check if user is connected
 */
export function isUserConnected(userId: string): boolean {
  return connectedUsers.has(userId);
}
