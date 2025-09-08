import { Op } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import sequelize from "../../config/sequelize.js";
import {
  Conversation,
  Message,
  ConversationParticipant,
  User,
} from "../../models/index.js";
import logger from "../../config/logger.js";
import { SOCKET_EVENTS } from "../../shared/socket-events.js";
import {
  isAdmin,
  canMessageRole,
  buildConversationDto,
} from "../../utils/messagingShared.js";
import SessionService from "../../services/sessionService.js";

/**
 * Modern Messaging Socket Handler
 * Handles real-time messaging events with proper error handling and validation
 */
export class MessagingHandler {
  constructor(io, socket, connectionManager) {
    this.io = io;
    this.socket = socket;
    this.connectionManager = connectionManager;
    this.user = socket.user;

    this.setupEventHandlers();
  }

  /**
   * Update session activity for messaging events
   * @private
   */
  async _updateSessionActivity() {
    try {
      const token = this.socket.handshake.auth?.token || this.socket.handshake.headers?.cookie?.match(/accessToken=([^;]+)/)?.[1];
      if (token) {
        await SessionService.updateSessionActivity(token);
      }
    } catch (error) {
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
    this.socket.on(
      SOCKET_EVENTS.CONVERSATION_JOIN,
      this.handleJoinConversation.bind(this)
    );

    // Leave conversation room
    this.socket.on(
      SOCKET_EVENTS.CONVERSATION_LEAVE,
      this.handleLeaveConversation.bind(this)
    );

    // Send message
    this.socket.on(
      SOCKET_EVENTS.MESSAGE_SEND,
      this.handleSendMessage.bind(this)
    );

    // Mark messages as read
    this.socket.on(
      SOCKET_EVENTS.MESSAGE_READ,
      this.handleMarkAsRead.bind(this)
    );

    // Mark messages as opened
    this.socket.on(
      SOCKET_EVENTS.MESSAGE_OPENED,
      this.handleMarkAsOpened.bind(this)
    );

    // Typing indicators
    this.socket.on(
      SOCKET_EVENTS.TYPING_START,
      this.handleTypingStart.bind(this)
    );
    this.socket.on(SOCKET_EVENTS.TYPING_STOP, this.handleTypingStop.bind(this));

    // Get conversations list
    this.socket.on(
      SOCKET_EVENTS.CONVERSATIONS_GET,
      this.handleGetConversations.bind(this)
    );

    logger.debug(`MessagingHandler initialized for user ${this.user.id}`);
  }

  /**
   * Handle joining a conversation room
   */
  async handleJoinConversation(data, callback) {
    try {
      // Update session activity
      await this._updateSessionActivity();
      
      logger.debug(`handleJoinConversation called`);
      const { conversationId } = data;

      if (!conversationId) {
        logger.debug(`Missing conversationId`);
        return this.sendError(callback, "conversationId is required");
      }

      // Verify user is participant
      const participant = await ConversationParticipant.findOne({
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

      logger.debug(
        `User ${this.user.id} joined conversation ${conversationId}`
      );
    } catch (error) {
      logger.error("Error joining conversation:", error);
      this.sendError(callback, "Failed to join conversation");
    }
  }

  /**
   * Handle leaving a conversation room
   */
  async handleLeaveConversation(data, callback) {
    try {
      // Update session activity
      await this._updateSessionActivity();
      
      const { conversationId } = data;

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
    } catch (error) {
      logger.error("Error leaving conversation:", error);
      this.sendError(callback, "Failed to leave conversation");
    }
  }

  /**
   * Handle sending a message
   */
  async handleSendMessage(data, callback) {
    try {
      // Update session activity
      await this._updateSessionActivity();
      
      const { recipientId, content, conversationId, tempId } = data;

      if (!content || content.trim().length === 0) {
        return this.sendError(callback, "Message content is required");
      }

      if (!recipientId && !conversationId) {
        return this.sendError(
          callback,
          "Either recipientId or conversationId is required"
        );
      }

      // Validate recipient permissions (policy shared with REST)
      if (recipientId) {
        const recipient = await User.findByPk(recipientId);
        if (!recipient) {
          return this.sendError(callback, "Recipient not found");
        }
        if (!canMessageRole(this.user.role, recipient.role)) {
          return this.sendError(
            callback,
            "You can only send messages to admin users"
          );
        }
      }

      let conversation;

      if (conversationId) {
        // Use existing conversation and verify participant
        conversation = await Conversation.findByPk(conversationId);
        if (!conversation) {
          return this.sendError(callback, "Conversation not found");
        }
        const isParticipant = await ConversationParticipant.findOne({
          where: { conversation_id: conversationId, user_id: this.user.id },
        });
        if (!isParticipant) {
          return this.sendError(callback, "Access denied to this conversation");
        }
      } else {
        // Find or create conversation
        const participants = await ConversationParticipant.findAll({
          where: {
            user_id: { [Op.in]: [this.user.id, recipientId] },
          },
          attributes: ["conversation_id"],
          group: ["conversation_id"],
          having: sequelize.literal("COUNT(DISTINCT user_id) = 2"),
        });

        if (participants.length > 0) {
          conversation = await Conversation.findByPk(
            participants[0].conversation_id
          );
        } else {
          // Create new conversation
          // Include participant1_id/participant2_id for legacy schema compatibility.
          // Sequelize will ignore unknown attributes if the model doesn't define them (modern schema).
          conversation = await Conversation.create({
            id: uuidv4(),
            participant1_id: this.user.id,
            participant2_id: recipientId,
          });

          // Add participants
          await ConversationParticipant.bulkCreate([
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
        }
      }

      // Determine recipient_id
      let actualRecipientId = recipientId;
      if (!actualRecipientId && conversationId) {
        // For existing conversations, find the other participant
        const participants = await ConversationParticipant.findAll({
          where: { conversation_id: conversationId },
          attributes: ["user_id"],
        });
        actualRecipientId = participants.find(
          (p) => p.user_id !== this.user.id
        )?.user_id;
      }

      if (!actualRecipientId) {
        return this.sendError(callback, "Could not determine recipient");
      }

      // Create the message
      const message = await Message.create({
        id: uuidv4(),
        conversation_id: conversation.id,
        sender_id: this.user.id,
        recipient_id: actualRecipientId,
        sender_type: isAdmin(this.user.role) ? "admin" : "user",
        content: content.trim(),
        read_status: { [this.user.id]: new Date().toISOString() },
      });

      // Update conversation timestamp
      await conversation.update({
        last_message_at: message.created_at,
      });

      // Load message with sender info
      const fullMessage = await Message.findByPk(message.id, {
        include: [
          {
            model: User,
            as: "sender",
            attributes: ["id", "username", "name", "role"],
          },
        ],
      });

      const messageData = {
        id: fullMessage.id,
        content: fullMessage.content,
        timestamp: fullMessage.created_at,
        sender: fullMessage.sender,
        senderType: fullMessage.sender_type,
        conversationId: conversation.id,
        tempId, // echo client temp id for optimistic reconciliation
      };

      // Send success response immediately after persistence
      this.sendSuccess(callback, {
        message: messageData,
        conversationId: conversation.id,
      });

      // Best-effort: emit to conversation room
      try {
        this.io
          .to(`conversation:${conversation.id}`)
          .emit(SOCKET_EVENTS.MESSAGE_NEW, messageData);
      } catch (emitErr) {
        logger.warn("[MessagingHandler] Failed to emit message:new", {
          error: emitErr?.message,
        });
      }

      // Best-effort: check if recipient is currently in the conversation room and mark opened
      try {
        const recipientSocketId = this.getRecipientSocketInRoom(
          conversation.id,
          actualRecipientId
        );
        if (recipientSocketId) {
          await this.markNewMessageAsOpened(
            fullMessage.id,
            conversation.id,
            actualRecipientId
          );
        }
      } catch (openedErr) {
        logger.warn("[MessagingHandler] Failed during opened-status handling", {
          error: openedErr?.message,
        });
      }

      // Best-effort: emit conversation mapping for temp -> real reconciliation
      try {
        if (!conversationId && tempId) {
          // Load participants with user details to send to frontend for immediate reconciliation
          let participantsWithUsers = [];
          try {
            const parts = await ConversationParticipant.findAll({
              where: { conversation_id: conversation.id },
              include: [
                {
                  model: User,
                  as: "user",
                  attributes: ["id", "username", "name", "role"],
                },
              ],
            });
            participantsWithUsers = parts.map((p) => p.user).filter(Boolean);
          } catch (loadErr) {
            logger.warn(
              "[MessagingHandler] Failed loading participants for conversation:created",
              { error: loadErr?.message }
            );
          }

          const otherParticipant = participantsWithUsers.find(
            (u) => u && u.id !== this.user.id
          );

          this.socket.emit("conversation:created", {
            tempId,
            conversationId: conversation.id,
            participants: participantsWithUsers,
            otherParticipant,
          });
        }
      } catch (mapErr) {
        logger.warn("[MessagingHandler] Failed to emit conversation:created", {
          error: mapErr?.message,
        });
      }

      logger.debug(
        `Message sent by user ${this.user.id} in conversation ${conversation.id}`
      );
    } catch (error) {
      logger.error("Error sending message:", error);
      this.sendError(callback, "Failed to send message");
    }
  }

  /**
   * Handle marking messages as opened
   */
  async handleMarkAsOpened(data, callback) {
    try {
      // Update session activity
      await this._updateSessionActivity();
      
      const { conversationId, messageIds } = data;

      logger.debug(`handleMarkAsOpened called`, {
        conversationId,
        messageIdsCount: Array.isArray(messageIds) ? messageIds.length : 0,
        userId: this.user.id,
      });

      if (!conversationId || !messageIds || !Array.isArray(messageIds)) {
        return this.sendError(
          callback,
          "conversationId and messageIds array are required"
        );
      }

      // Verify user is participant
      const participant = await ConversationParticipant.findOne({
        where: {
          conversation_id: conversationId,
          user_id: this.user.id,
        },
      });

      if (!participant) {
        return this.sendError(callback, "Access denied to this conversation");
      }

      // Bulk update opened status for messages without loading rows
      // Step 1: preselect ids that actually need update (TEXT-safe using CAST to JSON)
      const [rowsForOpen] = await sequelize.query(
        `
        SELECT id
        FROM messages
        WHERE id IN (:ids)
          AND conversation_id = :convId
          AND (
            opened_status IS NULL
            OR opened_status = ''
            OR JSON_EXTRACT(CAST(opened_status AS JSON), '$."${this.user.id}"') IS NULL
          )
        `,
        { replacements: { ids: messageIds, convId: conversationId } }
      );
      const idsNeedingOpen = Array.isArray(rowsForOpen)
        ? rowsForOpen.map((r) => r.id)
        : [];

      const openedAtTs = new Date().toISOString();
      if (idsNeedingOpen.length > 0) {
        await sequelize.query(
          `
          UPDATE messages
          SET opened_status = JSON_SET(
            COALESCE(CAST(opened_status AS JSON), JSON_OBJECT()),
            '$."${this.user.id}"',
            :ts
          )
          WHERE id IN (:ids)
            AND conversation_id = :convId
          `,
          {
            replacements: {
              ids: idsNeedingOpen,
              convId: conversationId,
              ts: openedAtTs,
              userId: this.user.id,
            },
          }
        );
      }

      // Notify all participants (including sender) about opened status
      const openedAt = new Date().toISOString();
      const eventData = {
        userId: this.user.id,
        messageIds,
        conversationId,
        openedAt,
      };

      logger.debug(`Emitting message:opened event`);
      this.io
        .to(`conversation:${conversationId}`)
        .emit(SOCKET_EVENTS.MESSAGE_OPENED, {
          userId: this.user.id,
          messageIds: idsNeedingOpen,
          conversationId,
          openedAt: openedAtTs,
        });

      this.sendSuccess(callback, { updatedCount: idsNeedingOpen.length });

      logger.debug(
        `User ${this.user.id} marked ${idsNeedingOpen.length} messages as opened`
      );
    } catch (error) {
      logger.error("Error marking messages as opened:", error);
      this.sendError(callback, "Failed to mark messages as opened");
    }
  }

  /**
   * Mark messages as delivered and opened when user joins conversation
   */
  async markMessagesAsDelivered(conversationId, userId) {
    try {
      logger.debug(`Marking messages as delivered and opened`, {
        userId,
        conversationId,
      });

      // Bulk mark as delivered only (do not auto-mark opened on join)
      const deliveredAtTs = new Date().toISOString();
      await sequelize.query(
        `
        UPDATE messages
        SET delivered_status = JSON_SET(
          COALESCE(CAST(delivered_status AS JSON), JSON_OBJECT()),
          '$."${userId}"',
          :ts
        )
        WHERE conversation_id = :convId
          AND sender_id <> :userId
          AND (
            delivered_status IS NULL
            OR delivered_status = ''
            OR JSON_EXTRACT(CAST(delivered_status AS JSON), '$."${userId}"') IS NULL
          )
        `,
        { replacements: { convId: conversationId, userId, ts: deliveredAtTs } }
      );

      // Fetch affected ids for event payload
      const [affectedDelivered] = await sequelize.query(
        `
        SELECT id
        FROM messages
        WHERE conversation_id = :convId
          AND sender_id <> :userId
          AND JSON_EXTRACT(CAST(delivered_status AS JSON), '$."${userId}"') = :ts
        `,
        { replacements: { convId: conversationId, userId, ts: deliveredAtTs } }
      );
      const deliveredIds = Array.isArray(affectedDelivered)
        ? affectedDelivered.map((r) => r.id)
        : [];

      if (deliveredIds.length > 0) {
        const deliveryEventData = {
          conversationId,
          deliveredTo: userId,
          deliveredAt: deliveredAtTs,
          messages: deliveredIds.map((id) => ({
            id,
            deliveredAt: deliveredAtTs,
            deliveredTo: userId,
          })),
        };

        this.io
          .to(`conversation:${conversationId}`)
          .emit(SOCKET_EVENTS.MESSAGE_DELIVERED, deliveryEventData);

        logger.debug(`Marked messages as delivered`, {
          count: deliveredIds.length,
        });
      }
    } catch (error) {
      console.error(
        "[MessagingHandler] Error marking messages as delivered and opened:",
        error
      );
    }
  }

  /**
   * Helper method to check if recipient is currently in the conversation room
   */
  getRecipientSocketInRoom(conversationId, recipientId) {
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
    } catch (error) {
      logger.error("Error checking recipient in room:", error);
      return null;
    }
  }

  /**
   * Helper method to mark a new message as opened immediately
   */
  async markNewMessageAsOpened(messageId, conversationId, recipientId) {
    try {
      const message = await Message.findByPk(messageId);
      if (!message) return;

      const timestamp = new Date().toISOString();
      const currentOpenedStatus = message.opened_status || {};

      // Mark as opened for the recipient
      currentOpenedStatus[recipientId] = timestamp;
      await message.update({ opened_status: currentOpenedStatus });

      // Emit opened status event for real-time double checkmark
      const openedEventData = {
        userId: recipientId,
        messageIds: [messageId],
        conversationId,
        openedAt: timestamp,
      };

      this.io
        .to(`conversation:${conversationId}`)
        .emit(SOCKET_EVENTS.MESSAGE_OPENED, openedEventData);

      logger.debug(`Marked new message as opened immediately`, {
        messageId,
        recipientId,
        conversationId,
      });
    } catch (error) {
      logger.error("Error marking new message as opened:", error);
    }
  }

  /**
   * Handle marking messages as read
   */
  async handleMarkAsRead(data, callback) {
    try {
      // Update session activity
      await this._updateSessionActivity();
      
      const { conversationId, messageIds } = data;

      if (!conversationId || !messageIds || !Array.isArray(messageIds)) {
        return this.sendError(
          callback,
          "conversationId and messageIds array are required"
        );
      }

      // Verify user is participant
      const participant = await ConversationParticipant.findOne({
        where: {
          conversation_id: conversationId,
          user_id: this.user.id,
        },
      });

      if (!participant) {
        return this.sendError(callback, "Access denied to this conversation");
      }

      // Per-message updates removed; using bulk UPDATE path below for performance

      // Bulk update read status: preselect ids needing update
      const [rowsForRead] = await sequelize.query(
        `
        SELECT id
        FROM messages
        WHERE id IN (:ids)
          AND conversation_id = :convId
          AND (
            read_status IS NULL
            OR read_status = ''
            OR JSON_EXTRACT(CAST(read_status AS JSON), '$."${this.user.id}"') IS NULL
          )
        `,
        { replacements: { ids: messageIds, convId: conversationId } }
      );
      const idsNeedingRead = Array.isArray(rowsForRead)
        ? rowsForRead.map((r) => r.id)
        : [];

      const readAtTs = new Date().toISOString();
      if (idsNeedingRead.length > 0) {
        await sequelize.query(
          `
          UPDATE messages
          SET read_status = JSON_SET(
            COALESCE(CAST(read_status AS JSON), JSON_OBJECT()),
            '$."${userId}"',
            :ts
          )
          WHERE id IN (:ids)
            AND conversation_id = :convId
          `,
          {
            replacements: {
              ids: idsNeedingRead,
              convId: conversationId,
              ts: readAtTs,
              userId: this.user.id,
            },
          }
        );
      }

      // Notify all participants (including sender) about read status
      this.io
        .to(`conversation:${conversationId}`)
        .emit(SOCKET_EVENTS.MESSAGE_READ, {
          userId: this.user.id,
          messageIds: idsNeedingRead,
          conversationId,
          readAt: readAtTs,
        });

      this.sendSuccess(callback, { updatedCount: idsNeedingRead.length });

      logger.debug(
        `User ${this.user.id} marked ${idsNeedingRead.length} messages as read`
      );
    } catch (error) {
      logger.error("Error marking messages as read:", error);
      this.sendError(callback, "Failed to mark messages as read");
    }
  }

  /**
   * Handle typing start
   */
  async handleTypingStart(data, callback) {
    try {
      // Update session activity
      await this._updateSessionActivity();
      
      const { conversationId } = data;

      if (!conversationId) {
        return this.sendError(callback, "conversationId is required");
      }

      // Notify other participants
      this.socket.to(`conversation:${conversationId}`).emit("typing:user", {
        userId: this.user.id,
        username: this.user.username,
        conversationId,
        isTyping: true,
      });

      this.sendSuccess(callback, { conversationId });
    } catch (error) {
      logger.error("Error handling typing start:", error);
      this.sendError(callback, "Failed to handle typing start");
    }
  }

  /**
   * Handle typing stop
   */
  async handleTypingStop(data, callback) {
    try {
      // Update session activity
      await this._updateSessionActivity();
      
      const { conversationId } = data;

      if (!conversationId) {
        return this.sendError(callback, "conversationId is required");
      }

      // Notify other participants
      this.socket.to(`conversation:${conversationId}`).emit("typing:user", {
        userId: this.user.id,
        username: this.user.username,
        conversationId,
        isTyping: false,
      });

      this.sendSuccess(callback, { conversationId });
    } catch (error) {
      logger.error("Error handling typing stop:", error);
      this.sendError(callback, "Failed to handle typing stop");
    }
  }

  /**
   * Handle getting conversations list
   */
  async handleGetConversations(data, callback) {
    try {
      // Update session activity
      await this._updateSessionActivity();
      
      const conversations = await Conversation.findAll({
        include: [
          {
            model: ConversationParticipant,
            as: "participants",
            include: [
              {
                model: User,
                as: "user",
                attributes: ["id", "username", "name", "role"],
              },
            ],
          },
        ],
        where: {
          id: {
            [Op.in]: await ConversationParticipant.findAll({
              where: { user_id: this.user.id },
              attributes: ["conversation_id"],
            }).then((participants) =>
              participants.map((p) => p.conversation_id)
            ),
          },
        },
        attributes: ["id", "last_message_at", "updated_at"],
        order: [["last_message_at", "DESC"]],
      });

      // Fetch last messages via last_message_id for these conversations
      const conversationIds = conversations.map((c) => c.id);
      let lastMsgByConv = {};
      if (conversationIds.length > 0) {
        try {
          const [rowsLast] = await sequelize.query(
            `
            SELECT
              c.id AS conv_id,
              m.id AS msg_id,
              m.content AS msg_content,
              m.created_at AS msg_created_at,
              u.id AS sender_id,
              u.username AS sender_username,
              u.name AS sender_name
            FROM conversations c
            LEFT JOIN messages m ON m.id = c.last_message_id
            LEFT JOIN users u ON u.id = m.sender_id
            WHERE c.id IN (:convIds)
            `,
            { replacements: { convIds: conversationIds } }
          );
          for (const r of rowsLast) {
            lastMsgByConv[r.conv_id] = buildLastMessageFromRow(r);
          }
        } catch (e) {
          logger.warn(
            "[MessagingHandler] Failed fetching last messages via last_message_id",
            { error: e?.message }
          );
        }
      }

      // Calculate unread counts for each conversation based on opened_status
      const unreadCounts = await Message.findAll({
        attributes: [
          "conversation_id",
          [sequelize.fn("COUNT", sequelize.col("id")), "unread_count"],
        ],
        where: {
          conversation_id: { [Op.in]: conversationIds },
          recipient_id: this.user.id,
          is_deleted: false,
          [Op.or]: [
            { opened_status: null },
            {
              opened_status: {
                [Op.notLike]: `%"${this.user.id}":%`,
              },
            },
          ],
        },
        group: ["conversation_id"],
        raw: true,
      });

      // Create a map for quick lookup
      const unreadCountMap = {};
      unreadCounts.forEach((item) => {
        unreadCountMap[item.conversation_id] = parseInt(item.unread_count) || 0;
      });

      // Format conversations using shared DTO
      const formattedConversations = conversations.map((conversation) => {
        const otherParticipant = conversation.participants.find(
          (p) => p.user_id !== this.user.id
        );
        const lm = lastMsgByConv[conversation.id] || null;
        return buildConversationDto({
          conversationId: conversation.id,
          otherParticipant: otherParticipant ? otherParticipant.user : null,
          lastMessage: lm,
          lastMessageAt: conversation.last_message_at,
          updatedAt: conversation.updated_at,
          unreadCount: unreadCountMap[conversation.id] || 0,
        });
      });

      this.sendSuccess(callback, { conversations: formattedConversations });
    } catch (error) {
      logger.error("Error getting conversations:", error);
      this.sendError(callback, "Failed to get conversations");
    }
  }

  /**
   * Send success response
   */
  sendSuccess(callback, data = {}) {
    if (callback && typeof callback === "function") {
      callback({ success: true, data });
    }
  }

  /**
   * Send error response
   */
  sendError(callback, message) {
    if (callback && typeof callback === "function") {
      callback({ success: false, error: message });
    }
  }
}

/**
 * Setup messaging handlers for a socket
 */
export const setupMessagingHandlers = (io, socket, connectionManager) => {
  new MessagingHandler(io, socket, connectionManager);
};
