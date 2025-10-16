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
import AcknowledgmentHandler from "./acknowledgmentHandler.js";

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
let ackHandler: AcknowledgmentHandler | null = null; // Acknowledgment handler (Phase 4)

/**
 * Middleware for authentication
 */
const authMiddleware = async (socket: Socket, next: (err?: Error) => void) => {
  try {
    // Prefer token from handshake auth, otherwise fall back to Authorization header or cookies
    let token: string | null = socket.handshake?.auth?.token || null;

    if (!token) {
      try {
        const { extractAuthToken } = await import("../middleware/socketAuth.js");
        // Build a minimal req-like object for the extractor
        const reqLike: any = {
          headers: socket.handshake?.headers || {},
          auth: { token: socket.handshake?.auth?.token },
        };
        token = extractAuthToken(reqLike);
        if (token) {
          logger.debug("[Socket Auth] Token extracted via fallback (header/cookie)");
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

  if (now - lastActivity < 100) {
    // 100ms per event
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
    const ipHeader = (socket.handshake.headers["x-forwarded-for"] as string) || "";
    const forwardedIp = typeof ipHeader === "string" ? ipHeader.split(",")[0].trim() : "";
    const socketIp =
      forwardedIp ||
      (socket.handshake.address as any) ||
      (socket as any).request?.socket?.remoteAddress ||
      "unknown";

    const status = await getBlockStatus(socketIp);
    if (status.blocked) {
      const expiresAt = status.expiresAt || Date.now() + 3600 * 1000;
      const expiresIn = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      logger.warn(`[Socket] Blocked IP attempted WS connect: ${socketIp}`, { expiresIn });
      const err: any = new Error("IP_BLOCKED");
      err.data = {
        code: "IP_BLOCKED",
        error: "Access temporarily blocked due to suspicious activity",
        expiresAt,
        expiresIn,
      };
      return next(err);
    }
    return next();
  } catch (e) {
    // On error, be safe and block the connection
    const err: any = new Error("IP_BLOCK_CHECK_FAILED");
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
  (socket as any)._location =
    socket.handshake.headers["x-forwarded-for"] ||
    socket.handshake.headers["x-real-ip"] ||
    socket.handshake.address ||
    "Unknown";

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
  // Handle new message - NOW WITH DATABASE PERSISTENCE
  socket.on(SOCKET_EVENTS.MESSAGE_SEND, async (data, callback) => {
    try {
      // Import models at handler level to avoid circular dependencies
      const { Message, Conversation, ConversationParticipant, User } = await import(
        "../models/index.js"
      );
      const { v4: uuidv4 } = await import("uuid");
      const sequelize = (await import("../config/sequelize.js")).default;

      // Validation
      if (!data?.content || (!data?.recipientId && !data?.conversationId)) {
        return callback?.({ success: false, error: "Invalid message data" });
      }

      const senderId = socket.user.id;
      const content = String(data.content).trim();
      const recipientId = data.recipientId ? String(data.recipientId) : null;
      const conversationId = data.conversationId ? String(data.conversationId) : null;

      if (!content) {
        return callback?.({ success: false, error: "Message content cannot be empty" });
      }

      // Find or create conversation
      let conversation: any = null;
      let actualRecipientId: string | null = recipientId;

      if (conversationId) {
        // Use existing conversation
        conversation = await (Conversation as any).findByPk(conversationId);
        if (!conversation) {
          return callback?.({ success: false, error: "Conversation not found" });
        }
        // Verify sender is a participant
        const isParticipant = await (ConversationParticipant as any).findOne({
          where: { conversation_id: conversationId, user_id: senderId },
        });
        if (!isParticipant) {
          return callback?.({ success: false, error: "Access denied to this conversation" });
        }
        // Determine recipient from other participant
        if (!actualRecipientId) {
          const participants = await (ConversationParticipant as any).findAll({
            where: { conversation_id: conversationId },
            attributes: ["user_id"],
          });
          actualRecipientId =
            (participants as any[]).find((p: any) => p.user_id !== senderId)?.user_id || null;
        }
      } else if (recipientId) {
        // Find or create conversation with recipient
        const { Op } = await import("sequelize");
        const existingParticipants = await (ConversationParticipant as any).findAll({
          attributes: ["conversation_id"],
          where: { user_id: { [Op.in]: [senderId, recipientId] } },
          group: ["conversation_id"],
          having: (sequelize as any).literal("COUNT(DISTINCT user_id) = 2"),
          subQuery: false,
          raw: true,
        });

        if (existingParticipants.length > 0) {
          conversation = await (Conversation as any).findByPk(
            (existingParticipants as any)[0].conversation_id,
          );
        } else {
          // Create new conversation
          const newId = uuidv4();
          conversation = await (Conversation as any).create({
            id: newId,
            participant1_id: senderId,
            participant2_id: recipientId,
          });
          await (ConversationParticipant as any).bulkCreate([
            { id: uuidv4(), conversation_id: conversation.id, user_id: senderId },
            { id: uuidv4(), conversation_id: conversation.id, user_id: recipientId },
          ]);
        }
        actualRecipientId = recipientId;
      }

      if (!conversation || !actualRecipientId) {
        return callback?.({
          success: false,
          error: "Could not determine conversation or recipient",
        });
      }

      // Prevent duplicate: if exact same message exists within 2 seconds, return it
      try {
        const twoSecondsAgo = new Date(Date.now() - 2000);
        const [recentDuplicates] = await (sequelize as any).query(
          `SELECT id FROM messages
           WHERE conversation_id = ?
           AND sender_id = ?
           AND content = ?
           AND created_at > ?
           LIMIT 1`,
          {
            replacements: [conversation.id, senderId, content.trim(), twoSecondsAgo],
            type: (sequelize as any).QueryTypes.SELECT,
          },
        );

        if (Array.isArray(recentDuplicates) && recentDuplicates.length > 0) {
          const existingId = (recentDuplicates as any)[0].id;
          logger.warn("Duplicate message prevented", {
            existingId,
            tempId: data.tempId,
            conversationId: conversation.id,
          });
          const fullMessage = await (Message as any).findByPk(existingId, {
            include: [
              { model: User, as: "sender", attributes: ["id", "username", "name", "role"] },
              { model: User, as: "recipient", attributes: ["id", "username", "name", "role"] },
            ],
          });
          return callback?.({
            success: true,
            data: {
              message: {
                id: fullMessage.id,
                content: fullMessage.content,
                timestamp: fullMessage.created_at,
                conversationId: conversation.id,
                sender: fullMessage.sender,
                recipient: fullMessage.recipient,
                senderType: fullMessage.sender_type,
                tempId: data.tempId,
              },
              conversationId: conversation.id,
              isDuplicate: true,
            },
          });
        }
      } catch (e) {
        logger.debug("Duplicate check error (non-blocking)", { error: (e as any).message });
      }

      // **CRITICAL: SAVE MESSAGE TO DATABASE**
      const message = await (sequelize as any).transaction(async (t: any) => {
        const [results] = await (sequelize as any).query(
          `SELECT COALESCE(MAX(sequence), 0) + 1 as next_sequence
           FROM messages
           WHERE conversation_id = :conversationId`,
          {
            replacements: { conversationId: conversation.id },
            transaction: t,
            type: (sequelize as any).QueryTypes.SELECT,
          },
        );
        const sequence = (results as any).next_sequence;

        const newMessage = await (Message as any).create(
          {
            id: uuidv4(),
            conversation_id: conversation.id,
            sender_id: senderId,
            recipient_id: actualRecipientId,
            // Treat super_admin and co_admin as admin senders
            sender_type:
              socket.user?.role === "super_admin" ||
              socket.user?.role === "co_admin" ||
              socket.user?.role === "admin"
                ? "admin"
                : "user",
            content: content,
            sequence,
            client_timestamp: data.clientTimestamp ? new Date(data.clientTimestamp) : null,
            read_status: { [senderId]: new Date().toISOString() },
          },
          { transaction: t },
        );
        return newMessage;
      });

      // Update conversation metadata
      await (conversation as any).update({
        last_message_at: new Date(),
        last_message_id: message.id,
        updated_at: new Date(),
      });

      // Get full message with sender info (recipient association not defined in models)
      const fullMessage = await (Message as any).findByPk(message.id, {
        include: [{ model: User, as: "sender", attributes: ["id", "username", "name", "role"] }],
      });

      const messageResponse = {
        id: fullMessage.id,
        content: fullMessage.content,
        timestamp: fullMessage.created_at,
        conversationId: conversation.id,
        sender: fullMessage.sender,
        recipient: null, // Recipient info not loaded due to missing association
        senderType: fullMessage.sender_type,
        tempId: data.tempId,
      };

      // Phase 4: Send acknowledgment to sender
      if (ackHandler) {
        ackHandler.sendAcknowledgment({
          messageId: message.id,
          clientId: data.tempId,
          serverId: message.id,
          sequence: message.sequence,
          timestamp: new Date().getTime(),
          type: "acknowledged",
          userId: senderId,
          conversationId: conversation.id,
        });
      }

      // Broadcast to both sender and recipient so both see the conversation update
      // This ensures the sender's percakapan (conversations list) reflects the new conversation immediately
      const messageEvent = {
        message: messageResponse,
        conversationId: conversation.id,
      };

      io.to(`user:${senderId}`).emit(SOCKET_EVENTS.MESSAGE_NEW, messageEvent);
      socket.to(`user:${actualRecipientId}`).emit(SOCKET_EVENTS.MESSAGE_NEW, messageEvent);

      // Acknowledge to sender (callback)
      callback?.({
        success: true,
        data: {
          message: messageResponse,
          conversationId: conversation.id,
          sequence: message.sequence,
        },
      });

      logger.debug("Message saved via socket", {
        messageId: message.id,
        conversationId: conversation.id,
        sequence: message.sequence,
      });
    } catch (error) {
      logger.error("Error sending message via socket:", error);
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
      data: { conversationId: data.conversationId },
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

  // Phase 4: Handle delivery confirmation
  socket.on(SOCKET_EVENTS.MESSAGE_DELIVERED, (data) => {
    if (data?.messageId && data?.conversationId) {
      try {
        if (ackHandler) {
          ackHandler.handleDeliveryConfirmation(socket, {
            messageId: data.messageId,
            conversationId: data.conversationId,
            deliveredAt: data.deliveredAt || new Date().getTime(),
          });
        } else {
          // Fallback if ackHandler not initialized
          socket.to(data.conversationId).emit(SOCKET_EVENTS.MESSAGE_DELIVERED, {
            messageId: data.messageId,
            conversationId: data.conversationId,
            deliveredBy: socket.user.id,
            deliveredAt: data.deliveredAt || new Date().toISOString(),
          });
        }
      } catch (error) {
        logger.error("Error handling delivery confirmation:", error);
      }
    }
  });

  // Handle message read - simplified
  socket.on(SOCKET_EVENTS.MESSAGE_READ, (data) => {
    if (data?.messageIds || data?.messageId) {
      const messageIds = Array.isArray(data.messageIds)
        ? data.messageIds
        : data.messageId
          ? [data.messageId]
          : [];
      const conversationId = data.conversationId;

      if (messageIds.length > 0 && conversationId) {
        try {
          if (ackHandler) {
            ackHandler.handleReadConfirmation(socket, {
              messageIds,
              conversationId,
              readAt: data.readAt || new Date().getTime(),
            });
          } else {
            // Fallback if ackHandler not initialized
            socket.to(conversationId).emit(SOCKET_EVENTS.MESSAGE_READ, {
              messageIds,
              conversationId,
              readBy: socket.user.id,
              readAt: data.readAt || new Date().toISOString(),
            });
          }
        } catch (error) {
          logger.error("Error handling read confirmation:", error);
        }
      }
    }
  });

  // Handle get online users request
  socket.on("users:get-online", (data, callback) => {
    try {
      const onlineUsers = Array.from(connectedUsers.values()).map((connectedSocket) => ({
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
function trackConversationMembership(
  socket: AuthenticatedSocket,
  conversationId: string,
  userId: string,
) {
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

  // Phase 4: Initialize acknowledgment handler
  ackHandler = new AcknowledgmentHandler(io);
  logger.info("Acknowledgment handler initialized");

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
    connectedUsers: Array.from(connectedUsers.values()).map((socket) => ({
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

/**
 * Get acknowledgment handler stats (Phase 4 - for monitoring)
 */
export function getAcknowledgmentStats() {
  if (!ackHandler) {
    return { pendingAcknowledgments: 0 };
  }

  return {
    pendingAcknowledgments: ackHandler.getPendingCount(),
  };
}
