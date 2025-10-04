import { Op } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import crypto from "crypto";
import sequelize from "../../config/sequelize.js";
import { Conversation, Message, ConversationParticipant, User } from "../../models/index.js";
import logger from "../../config/logger.js";
import { SOCKET_EVENTS } from "../../shared/socket-events.js";
import { isAdmin, canMessageRole, buildConversationDto } from "../../utils/messagingShared.js";
import SessionService from "../../services/sessionService.js";
import { rateLimiter } from "../../services/rateLimitService.js";
import { decrementUnreadCount, incrementUnreadCount, initializeUnreadCounters } from "../../utils/unreadCountManager.js";
import MessageService from "../../services/messaging/message.service.js";
import ConversationService from "../../services/messaging/conversation.service.js";
import NotificationService from "../../services/messaging/notification.service.js";
import ErrorHandlingService from "../../services/messaging/errorHandling.service.js";
import MonitoringService from "../../services/messaging/monitoringService.js";

/**
 * Modern Messaging Socket Handler (TypeScript port)
 * Behavior preserved from src/socket/handlers/MessagingHandler.js
 */
export class MessagingHandler {
  public io: any;
  public socket: any;
  public connectionManager: any;
  public user: any;

  public messageService: any;
  public conversationService: any;
  public notificationService: any;
  public errorHandler: any;
  public monitoring: any;

  constructor(io: any, socket: any, connectionManager: any) {
    this.io = io;
    this.socket = socket;
    this.connectionManager = connectionManager;
    this.user = socket.user;

    // Initialize services
    this.messageService = new MessageService();
    this.conversationService = new ConversationService();
    this.notificationService = new NotificationService(io);
    this.errorHandler = new ErrorHandlingService();
    this.monitoring = new MonitoringService();

    this.setupEventHandlers();
  }

  /**
   * Update session activity for messaging events
   * @private
   */
  async _updateSessionActivity() {
    try {
      const token =
        this.socket.handshake.auth?.token ||
        this.socket.handshake.headers?.cookie?.match(/accessToken=([^;]+)/)?.[1];
      if (token) {
        await (SessionService as any).updateSessionActivity(token);
      }
    } catch (error: any) {
      logger.debug(`Failed to update session activity in messaging: ${error.message}`);
    }
  }

  setupEventHandlers() {
    // Debug: Available message events
    logger.debug(`[MessagingHandler] Available message events`, {
      MESSAGE_SEND: SOCKET_EVENTS.MESSAGE_SEND,
      MESSAGE_READ: SOCKET_EVENTS.MESSAGE_READ,
      MESSAGE_OPENED: SOCKET_EVENTS.MESSAGE_OPENED,
      MESSAGE_DELIVERED: SOCKET_EVENTS.MESSAGE_DELIVERED,
    });

    // Join conversation room
    this.socket.on(SOCKET_EVENTS.CONVERSATION_JOIN, this.handleJoinConversation.bind(this));

    // Leave conversation room
    this.socket.on(SOCKET_EVENTS.CONVERSATION_LEAVE, this.handleLeaveConversation.bind(this));

    // Send message
    this.socket.on(SOCKET_EVENTS.MESSAGE_SEND, this.handleSendMessage.bind(this));

    // Mark messages as read
    this.socket.on(SOCKET_EVENTS.MESSAGE_READ, this.handleMarkAsRead.bind(this));

    // MESSAGE_OPENED removed - auto-mark as read when joining conversation

    // Typing indicators
    this.socket.on(SOCKET_EVENTS.TYPING_START, this.handleTypingStart.bind(this));
    this.socket.on(SOCKET_EVENTS.TYPING_STOP, this.handleTypingStop.bind(this));

    // Get conversations list
    this.socket.on(SOCKET_EVENTS.CONVERSATIONS_GET, this.handleGetConversations.bind(this));

    logger.debug(`MessagingHandler initialized for user ${this.user.id}`);
  }

  /**
   * Handle joining a conversation room
   */
  async handleJoinConversation(data: any, callback: any) {
    try {
      // Update session activity
      await this._updateSessionActivity();

      logger.debug(`handleJoinConversation called`);
      const { conversationId } = data || {};

      if (!conversationId) {
        logger.debug(`Missing conversationId`);
        return this.sendError(callback, "conversationId is required");
      }

      // Verify user is participant
      const participant = await (ConversationParticipant as any).findOne({
        where: {
          conversation_id: conversationId,
          user_id: this.user.id,
        },
      });

      if (!participant) {
        return this.sendError(callback, "Access denied to this conversation");
      }

      // Join the conversation room
      logger.debug(`Joining room`, { room: `conversation:${conversationId}` });
      await this.socket.join(`conversation:${conversationId}`);
      logger.debug(`Successfully joined room`, {
        room: `conversation:${conversationId}`,
      });

      // Mark undelivered messages as delivered when user joins
      await this.markMessagesAsDelivered(conversationId, this.user.id);

      // Notify other participants that user is online
      this.socket.to(`conversation:${conversationId}`).emit("user:online", {
        userId: this.user.id,
        username: this.user.username,
        conversationId,
      });

      this.sendSuccess(callback, { conversationId });

      logger.debug(`User ${this.user.id} joined conversation ${conversationId}`);
    } catch (error: any) {
      logger.error("Error joining conversation:", error);
      this.sendError(callback, "Failed to join conversation");
    }
  }

  /**
   * Handle leaving a conversation room
   */
  async handleLeaveConversation(data: any, callback: any) {
    try {
      // Update session activity
      await this._updateSessionActivity();

      const { conversationId } = data || {};

      if (!conversationId) {
        return this.sendError(callback, "conversationId is required");
      }

      // Leave the conversation room
      await this.socket.leave(`conversation:${conversationId}`);

      // Notify other participants that user went offline
      this.socket.to(`conversation:${conversationId}`).emit("user:offline", {
        userId: this.user.id,
        username: this.user.username,
        conversationId,
      });

      this.sendSuccess(callback, { conversationId });

      logger.debug(`User ${this.user.id} left conversation ${conversationId}`);
    } catch (error: any) {
      logger.error("Error leaving conversation:", error);
      this.sendError(callback, "Failed to leave conversation");
    }
  }

  /**
   * Handle sending a message
   */
  async handleSendMessage(data: any, callback: any) {
    try {
      // Update session activity
      await this._updateSessionActivity();

      // Check if user is blocked
      const blockStatus = await (rateLimiter as any).isBlocked(this.user.id);
      if (blockStatus.blocked) {
        return this.sendError(callback, `You are temporarily blocked: ${blockStatus.reason}`);
      }

      // Check rate limits
      const rateLimit = await (rateLimiter as any).checkMessageRateLimit(this.user.id);
      if (!rateLimit.allowed) {
        return this.sendError(callback, "Rate limit exceeded. Please slow down.");
      }

      const { recipientId, content, conversationId, tempId, clientTimestamp, messageHash } = data || {};

      if (!content || content.trim().length === 0) {
        return this.sendError(callback, "Message content is required");
      }

      if (!recipientId && !conversationId) {
        return this.sendError(callback, "Either recipientId or conversationId is required");
      }

      // Check for spam (temporarily disabled for testing)
      // const spamCheck = await (rateLimiter as any).checkSpam(this.user.id, content);
      // if (spamCheck.isSpam) {
      //   return this.sendError(callback, `Message flagged as spam: ${spamCheck.reason}`);
      // }

      // Generate message hash for deduplication
      const finalMessageHash =
        messageHash || this.generateMessageHash(content, this.user.id, clientTimestamp);

      // Validate user ID
      if (!this.user || !this.user.id) {
        logger.error("Invalid user session in handleSendMessage", {
          hasUser: !!this.user,
          userId: this.user?.id,
          socketId: this.socket.id
        });
        return this.sendError(callback, "Invalid user session");
      }

      // Additional validation for recipientId when provided
      if (recipientId && (typeof recipientId !== 'string' || recipientId.trim() === '')) {
        logger.error("Invalid recipientId provided", {
          recipientId,
          recipientIdType: typeof recipientId,
          senderId: this.user.id
        });
        return this.sendError(callback, "Invalid recipient ID");
      }

      // Validate recipient permissions (policy shared with REST)
      if (recipientId) {
        const recipient = await (User as any).findByPk(recipientId);
        if (!recipient) {
          return this.sendError(callback, "Recipient not found");
        }
        if (!canMessageRole(this.user.role, recipient.role)) {
          return this.sendError(callback, "You can only send messages to admin users");
        }
      }

      let conversation: any;

      if (conversationId) {
        // Use existing conversation and verify participant
        conversation = await (Conversation as any).findByPk(conversationId);
        if (!conversation) {
          return this.sendError(callback, "Conversation not found");
        }
        const isParticipant = await (ConversationParticipant as any).findOne({
          where: { conversation_id: conversationId, user_id: this.user.id },
        });
        if (!isParticipant) {
          return this.sendError(callback, "Access denied to this conversation");
        }
      } else {
        // Find or create conversation
        const participants = await (ConversationParticipant as any).findAll({
          where: {
            user_id: { [Op.in]: [this.user.id, recipientId] },
          },
          attributes: ["conversation_id"],
          group: ["conversation_id"],
          having: (sequelize as any).literal("COUNT(DISTINCT user_id) = 2"),
        });

        if (participants.length > 0) {
          conversation = await (Conversation as any).findByPk(participants[0].conversation_id);
        } else {
          // Validate required IDs before creating conversation
          if (!this.user.id || !recipientId) {
            logger.error("Cannot create conversation - missing required IDs", {
              hasUserId: !!this.user.id,
              userId: this.user.id,
              hasRecipientId: !!recipientId,
              recipientId: recipientId,
              socketId: this.socket.id
            });
            return this.sendError(callback, "Invalid user or recipient ID");
          }

          logger.debug("Creating new conversation", {
            senderId: this.user.id,
            recipientId: recipientId,
            senderRole: this.user.role
          });

          // Create new conversation with participant columns
          conversation = await (Conversation as any).create({
            id: uuidv4(),
            participant1_id: this.user.id,
            participant2_id: recipientId,
          });

          // Add participants
          await (ConversationParticipant as any).bulkCreate([
            {
              id: uuidv4(),
              conversation_id: conversation.id,
              user_id: this.user.id,
              user_type: this.user.role === "admin" ? "admin" : "user",
            },
            {
              id: uuidv4(),
              conversation_id: conversation.id,
              user_id: recipientId,
              user_type: "user",
            },
          ]);

          // Initialize unread counters for both participants (best-effort)
          try {
            await initializeUnreadCounters(conversation.id, this.user.id, recipientId);
          } catch (e: any) {
            logger.debug("[MessagingHandler] initializeUnreadCounters failed", { error: e?.message });
          }
        }
      }

      // Determine recipient_id
      let actualRecipientId = recipientId;
      if (!actualRecipientId && conversationId) {
        // For existing conversations, find the other participant
        const participants = await (ConversationParticipant as any).findAll({
          where: { conversation_id: conversationId },
          attributes: ["user_id"],
        });
        actualRecipientId = (participants as any[]).find((p: any) => p.user_id !== this.user.id)?.user_id;
      }

      if (!actualRecipientId) {
        return this.sendError(callback, "Could not determine recipient");
      }

      // Check for duplicate message
      if (finalMessageHash) {
        const existingMessage = await (Message as any).findOne({
          where: { message_hash: finalMessageHash },
        });
        if (existingMessage) {
          // Return existing message instead of creating duplicate
          const fullMessage = await (Message as any).findByPk(existingMessage.id, {
            include: [
              {
                model: User as any,
                as: "sender",
                attributes: ["id", "username", "name", "role"],
              },
            ],
          });

          const messageData = {
            id: (fullMessage as any).id,
            content: (fullMessage as any).content,
            timestamp: (fullMessage as any).created_at,
            sender: (fullMessage as any).sender,
            senderType: (fullMessage as any).sender_type,
            conversationId: conversation.id,
            sequence: (fullMessage as any).sequence,
            tempId,
            isDuplicate: true,
          };

          return this.sendSuccess(callback, {
            message: messageData,
            conversationId: conversation.id,
          });
        }
      }

      // Create the message with atomic sequence generation
      const message = await (sequelize as any).transaction(async (t: any) => {
        // Get next sequence number atomically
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

        // Create message with sequence
        return await (Message as any).create(
          {
            id: uuidv4(),
            conversation_id: conversation.id,
            sender_id: this.user.id,
            recipient_id: actualRecipientId,
            sender_type: isAdmin(this.user.role) ? "admin" : "user",
            content: (content as string).trim(),
            sequence,
            message_hash: finalMessageHash,
            client_timestamp: clientTimestamp ? new Date(clientTimestamp) : null,
            read_status: { [this.user.id]: new Date().toISOString() },
          },
          { transaction: t },
        );
      });

      // Update conversation denormalized fields for fast listing
      await conversation.update({
        last_message_at: (message as any).created_at,
        last_message_id: (message as any).id,
        updated_at: new Date(),
      });

      // Load message with sender info
      const fullMessage = await (Message as any).findByPk((message as any).id, {
        include: [
          {
            model: User as any,
            as: "sender",
            attributes: ["id", "username", "name", "role"],
          },
        ],
      });

      const messageData = {
        id: (fullMessage as any).id,
        content: (fullMessage as any).content,
        timestamp: (fullMessage as any).created_at,
        sender: (fullMessage as any).sender,
        senderType: (fullMessage as any).sender_type,
        conversationId: conversation.id,
        sequence: (fullMessage as any).sequence,
        tempId, // echo client temp id for optimistic reconciliation
      };

      // Send success response immediately after persistence
      this.sendSuccess(callback, {
        message: messageData,
        conversationId: conversation.id,
      });

      // Increment recipient's unread counter (best-effort; will be decremented if auto-read)
      try {
        await incrementUnreadCount(conversation.id, actualRecipientId, 1);
      } catch (incErr: any) {
        logger.debug("[MessagingHandler] incrementUnreadCount failed", { error: incErr?.message });
      }

      // Best-effort: broadcast to participants (covers sockets not yet joined to the room)
      try {
        const recipientUserIds = await this.getOtherParticipantIds(conversation.id);
        if (actualRecipientId && !recipientUserIds.includes(actualRecipientId)) {
          recipientUserIds.push(actualRecipientId);
        }

        await this.notificationService.broadcastNewMessage(conversation.id, messageData, {
          senderSocketId: this.socket.id,
          recipientUserIds,
        });
      } catch (emitErr: any) {
        logger.warn("[MessagingHandler] Failed to broadcast message:new", {
          error: emitErr?.message,
        });
      }

      // Best-effort: check if recipient is currently in the conversation room and mark opened
      try {
        const recipientSocketId = this.getRecipientSocketInRoom(conversation.id, actualRecipientId);
        if (recipientSocketId) {
          await this.markNewMessageAsRead((fullMessage as any).id, conversation.id, actualRecipientId);
        }
      } catch (openedErr: any) {
        logger.warn("[MessagingHandler] Failed during opened-status handling", {
          error: openedErr?.message,
        });
      }

      // Best-effort: emit conversation mapping for temp -> real reconciliation
      try {
        if (!conversationId && tempId) {
          // Load participants with user details to send to frontend for immediate reconciliation
          let participantsWithUsers: any[] = [];
          try {
            const parts = await (ConversationParticipant as any).findAll({
              where: { conversation_id: conversation.id },
              include: [
                {
                  model: User as any,
                  as: "user",
                  attributes: ["id", "username", "name", "role"],
                },
              ],
            });
            participantsWithUsers = (parts as any[]).map((p: any) => p.user).filter(Boolean);
          } catch (loadErr: any) {
            logger.warn("[MessagingHandler] Failed loading participants for conversation:created", {
              error: loadErr?.message,
            });
          }

          const otherParticipant = participantsWithUsers.find((u) => u && u.id !== this.user.id);

          this.socket.emit("conversation:created", {
            tempId,
            conversationId: conversation.id,
            participants: participantsWithUsers,
            otherParticipant,
          });
        }
      } catch (mapErr: any) {
        logger.warn("[MessagingHandler] Failed to emit conversation:created", {
          error: mapErr?.message,
        });
      }

      logger.debug(`Message sent by user ${this.user.id} in conversation ${conversation.id}`);
    } catch (error: any) {
      logger.error("Error sending message:", error);
      this.sendError(callback, "Failed to send message");
    }
  }

  // handleMarkAsOpened method removed - messages auto-marked as read when joining conversation

  /**
   * Mark messages as delivered and read when user joins conversation
   */
  async markMessagesAsDelivered(conversationId: any, userId: any) {
    try {
      logger.debug(`Marking messages as delivered and read`, {
        userId,
        conversationId,
      });

      // First get unread message IDs for this conversation and user
      const unreadMessages = await this.messageService.getUnreadMessageIds(conversationId, userId);

      if ((unreadMessages as any[]).length === 0) {
        logger.debug("No unread messages to mark", { conversationId, userId });
        return;
      }

      // Use service to mark messages as delivered and read
      const result = await this.messageService.markMessagesAsDeliveredAndRead(
        unreadMessages,
        conversationId,
        userId,
      );

      // Check if we have any messages that were processed
      const totalProcessedMessages = (result.deliveredMessageIds?.length || 0) + (result.readMessageIds?.length || 0);
      
      if (totalProcessedMessages > 0) {
        // Broadcast delivery status for delivered messages
        if (result.deliveredMessageIds && result.deliveredMessageIds.length > 0) {
          await this.notificationService.broadcastMessageDelivered(
            conversationId,
            result.deliveredMessageIds,
            userId,
            result.timestamp,
          );
        }

        // Broadcast read status for read messages
        if (result.readMessageIds && result.readMessageIds.length > 0) {
          await this.notificationService.broadcastMessagesRead(
            conversationId,
            result.readMessageIds,
            userId,
          );
        }

        // Update conversation unread count using unreadCountManager
        // Only decrement for messages that were marked as read
        if (result.readMessageIds && result.readMessageIds.length > 0) {
          await decrementUnreadCount(conversationId, userId, result.readMessageIds.length);
        }

        logger.debug(`Marked messages as delivered and read`, {
          deliveredCount: result.deliveredMessageIds?.length || 0,
          readCount: result.readMessageIds?.length || 0,
          totalProcessed: totalProcessedMessages,
        });
      }
    } catch (error: any) {
      console.error("[MessagingHandler] Error marking messages as delivered and read:", error);
    }
  }

  /**
   * Helper to gather other participant user IDs in a conversation
   */
  async getOtherParticipantIds(conversationId: any) {
    try {
      const participants = await (ConversationParticipant as any).findAll({
        where: { conversation_id: conversationId },
        attributes: ["user_id"],
      });
      return (participants as any[])
        .map((p: any) => p.user_id)
        .filter((id: any) => id && id !== this.user.id);
    } catch (error: any) {
      logger.warn("[MessagingHandler] Failed to load participant ids", {
        error: error?.message,
        conversationId,
      });
      return [];
    }
  }
  /**
   * Helper method to check if recipient is currently in the conversation room
   */
  getRecipientSocketInRoom(conversationId: any, recipientId: any) {
    try {
      const roomName = `conversation:${conversationId}`;
      const room = this.io.sockets.adapter.rooms.get(roomName);

      if (!room) return null;

      // Check each socket in the room to see if it belongs to the recipient
      for (const socketId of room) {
        const socket = this.io.sockets.sockets.get(socketId);
        if (socket && socket.user && socket.user.id === recipientId) {
          return socketId;
        }
      }
      return null;
    } catch (error: any) {
      logger.error("Error checking recipient in room:", error);
      return null;
    }
  }

  /**
   * Helper method to mark a new message as read immediately
   */
  async markNewMessageAsRead(messageId: any, conversationId: any, recipientId: any) {
    try {
      const message = await (Message as any).findByPk(messageId);
      if (!message) return;

      const timestamp = new Date().toISOString();
      const currentReadStatus = (message as any).read_status || {};

      // Mark as read for the recipient
      (currentReadStatus as any)[recipientId] = timestamp;
      await (message as any).update({ read_status: currentReadStatus });

      // Emit read status event for real-time double checkmark
      const readEventData = {
        userId: recipientId,
        messageIds: [messageId],
        conversationId,
        readAt: timestamp,
      };

      this.io.to(`conversation:${conversationId}`).emit(SOCKET_EVENTS.MESSAGE_READ, readEventData);

      logger.debug(`Marked new message as read immediately`, {
        messageId,
        recipientId,
        conversationId,
      });
    } catch (error: any) {
      logger.error("Error marking new message as read:", error);
    }
  }

  /**
   * Handle marking messages as read
   */
  async handleMarkAsRead(data: any, callback: any) {
    try {
      // Update session activity
      await this._updateSessionActivity();

      const { conversationId, messageIds } = data || {};

      if (!conversationId || !messageIds || !Array.isArray(messageIds)) {
        return this.sendError(callback, "conversationId and messageIds array are required");
      }

      // Validate conversation participation using service
      const isValidParticipant = await this.conversationService.validateParticipant(
        conversationId,
        this.user.id,
      );
      if (!isValidParticipant) {
        return this.sendError(callback, "Access denied to this conversation");
      }

      // Mark messages as read using service
      const result = await this.messageService.markMessagesAsRead(
        messageIds,
        conversationId,
        this.user.id,
      );

      // Broadcast read status using notification service
      await this.notificationService.broadcastMessagesRead(
        conversationId,
        result.messageIds,
        this.user.id,
      );

      this.sendSuccess(callback, { updatedCount: result.messageIds.length });

      logger.debug(`User ${this.user.id} marked ${result.messageIds.length} messages as read`);
    } catch (error: any) {
      logger.error("Error marking messages as read:", error);
      this.sendError(callback, "Failed to mark messages as read");
    }
  }

  /**
   * Handle typing start
   */
  async handleTypingStart(data: any, callback: any) {
    try {
      // Update session activity
      await this._updateSessionActivity();

      // Check typing rate limit
      const typingLimit = await (rateLimiter as any).checkTypingRateLimit(this.user.id);
      if (!typingLimit.allowed) {
        return this.sendError(callback, "Typing rate limit exceeded");
      }

      const { conversationId } = data || {};

      if (!conversationId) {
        return this.sendError(callback, "conversationId is required");
      }

      // Validate conversation participation using service
      const isValidParticipant = await this.conversationService.validateParticipant(
        conversationId,
        this.user.id,
      );
      if (!isValidParticipant) {
        return this.sendError(callback, "Access denied to this conversation");
      }

      // Broadcast typing start using notification service
      await this.notificationService.broadcastTypingStart(
        conversationId,
        this.user.id,
        this.socket,
      );

      this.sendSuccess(callback, { conversationId });
    } catch (error: any) {
      logger.error("Error handling typing start:", error);
      this.sendError(callback, "Failed to handle typing start");
    }
  }

  /**
   * Handle typing stop
   */
  async handleTypingStop(data: any, callback: any) {
    try {
      // Update session activity
      await this._updateSessionActivity();

      const { conversationId } = data || {};

      if (!conversationId) {
        return this.sendError(callback, "conversationId is required");
      }

      // Validate conversation participation using service
      const isValidParticipant = await this.conversationService.validateParticipant(
        conversationId,
        this.user.id,
      );
      if (!isValidParticipant) {
        return this.sendError(callback, "Access denied to this conversation");
      }

      // Broadcast typing stop using notification service
      await this.notificationService.broadcastTypingStop(conversationId, this.user.id, this.socket);

      this.sendSuccess(callback, { conversationId });
    } catch (error: any) {
      logger.error("Error handling typing stop:", error);
      this.sendError(callback, "Failed to handle typing stop");
    }
  }

  /**
   * Handle getting conversations list
   */
  async handleGetConversations(data: any, callback: any) {
    try {
      // Update session activity
      await this._updateSessionActivity();

      const { page = 1, limit = 20 } = data || {};

      // Get conversations list using service
      const result = await this.conversationService.getConversationsList(this.user.id, {
        page,
        limit,
      });

      this.sendSuccess(callback, result);

      logger.debug(`User ${this.user.id} retrieved ${result.conversations.length} conversations`);
    } catch (error: any) {
      logger.error("Error getting conversations:", error);
      this.sendError(callback, "Failed to get conversations");
    }
  }

  /**
   * Send success response
   */
  sendSuccess(callback: any, data: any = {}) {
    if (callback && typeof callback === "function") {
      callback({ success: true, data });
    }
  }

  /**
   * Send error response
   */
  sendError(callback: any, message: string) {
    if (callback && typeof callback === "function") {
      callback({ success: false, error: message });
    }
  }

  /**
   * Generate message hash for deduplication
   */
  generateMessageHash(content: string, senderId: string, clientTimestamp: any) {
    const data = `${content}:${senderId}:${clientTimestamp || Date.now()}`;
    return crypto.createHash("sha256").update(data).digest("hex").substring(0, 32);
  }
}

/**
 * Setup messaging handlers for a socket
 */
export const setupMessagingHandlers = (io: any, socket: any, connectionManager: any) => {
  new MessagingHandler(io, socket, connectionManager);
};
// No-op TS shim intentionally left empty. Use JS implementation directly.

