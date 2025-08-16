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

  setupEventHandlers() {
    // Debug: Check if MESSAGE_OPENED is available
    console.log(
      `[MessagingHandler] 🚨 DEBUG: MESSAGE_OPENED event = "${SOCKET_EVENTS.MESSAGE_OPENED}"`
    );
    console.log(`[MessagingHandler] 🚨 DEBUG: All MESSAGE events:`, {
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
      "message:opened", // Hardcoded temporarily to bypass import issue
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
      console.log(
        `[MessagingHandler] 🚨 DEBUG: handleJoinConversation called with:`,
        data
      );
      const { conversationId } = data;

      if (!conversationId) {
        console.log(`[MessagingHandler] 🚨 DEBUG: Missing conversationId`);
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
      console.log(
        `[MessagingHandler] 🚨 DEBUG: Joining room: conversation:${conversationId}`
      );
      await this.socket.join(`conversation:${conversationId}`);
      console.log(
        `[MessagingHandler] 🚨 DEBUG: Successfully joined room: conversation:${conversationId}`
      );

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

      // Validate recipient permissions for regular users
      if (recipientId && this.user.role === "lainnya") {
        const recipient = await User.findByPk(recipientId);
        if (!recipient) {
          return this.sendError(callback, "Recipient not found");
        }

        // Regular users can only message admin users
        if (!["super_admin", "co_admin"].includes(recipient.role)) {
          return this.sendError(
            callback,
            "You can only send messages to admin users"
          );
        }
      }

      let conversation;

      if (conversationId) {
        // Use existing conversation
        conversation = await Conversation.findByPk(conversationId);
        if (!conversation) {
          return this.sendError(callback, "Conversation not found");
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
          conversation = await Conversation.create({
            id: uuidv4(),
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
        sender_type: ["super_admin", "co_admin"].includes(this.user.role)
          ? "admin"
          : "user",
        content: content.trim(),
        read_status: JSON.stringify({
          [this.user.id]: new Date().toISOString(),
        }),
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

      // Emit to conversation room
      this.io
        .to(`conversation:${conversation.id}`)
        .emit("message:new", messageData);
      // If this was a new conversation initiated via recipientId, optionally emit a mapping
      if (!conversationId && tempId) {
        // Echo a conversation mapping so client can reconcile temp conversation id
        this.socket.emit("conversation:created", {
          tempId,
          conversationId: conversation.id,
        });
      }

      // Send success response
      this.sendSuccess(callback, {
        message: messageData,
        conversationId: conversation.id,
      });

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
      const { conversationId, messageIds } = data;

      console.log(`[MessagingHandler] 🚨 DEBUG: handleMarkAsOpened called!`, {
        conversationId,
        messageIds,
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

      // Update opened status for messages
      const messages = await Message.findAll({
        where: {
          id: { [Op.in]: messageIds },
          conversation_id: conversationId,
        },
      });

      for (const message of messages) {
        console.log(
          `[MessagingHandler] Processing message ${message.id} for opened status update`
        );

        // Ensure opened_status is properly parsed as an object
        let openedStatus;
        try {
          const rawOpenedStatus = message.getDataValue("opened_status");
          console.log(
            `[MessagingHandler] Raw opened_status:`,
            rawOpenedStatus,
            typeof rawOpenedStatus
          );

          if (typeof rawOpenedStatus === "string") {
            openedStatus = JSON.parse(rawOpenedStatus);
          } else if (
            typeof rawOpenedStatus === "object" &&
            rawOpenedStatus !== null
          ) {
            openedStatus = rawOpenedStatus;
          } else {
            openedStatus = {};
          }

          console.log(`[MessagingHandler] Parsed opened_status:`, openedStatus);
        } catch (e) {
          console.warn("Failed to parse opened_status, using empty object:", e);
          openedStatus = {};
        }

        const timestamp = new Date().toISOString();
        openedStatus[this.user.id] = timestamp;
        console.log(`[MessagingHandler] Updated opened_status:`, openedStatus);

        await message.update({ opened_status: openedStatus });
        console.log(
          `[MessagingHandler] Successfully updated message ${message.id} with timestamp ${timestamp}`
        );

        // Verify the update
        await message.reload();
        console.log(
          `[MessagingHandler] Verified opened_status after update:`,
          message.opened_status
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

      console.log(
        `[MessagingHandler] Emitting message:opened event:`,
        eventData
      );
      this.io
        .to(`conversation:${conversationId}`)
        .emit("message:opened", eventData);

      this.sendSuccess(callback, { updatedCount: messages.length });

      logger.debug(
        `User ${this.user.id} marked ${messages.length} messages as opened`
      );
    } catch (error) {
      logger.error("Error marking messages as opened:", error);
      this.sendError(callback, "Failed to mark messages as opened");
    }
  }

  /**
   * Mark messages as delivered when user joins conversation
   */
  async markMessagesAsDelivered(conversationId, userId) {
    try {
      console.log(
        `[MessagingHandler] Marking messages as delivered for user ${userId} in conversation ${conversationId}`
      );

      // Find all messages in this conversation that are not yet delivered to this user
      const messages = await Message.findAll({
        where: {
          conversation_id: conversationId,
          sender_id: { [Op.ne]: userId }, // Don't mark own messages as delivered
        },
      });

      const timestamp = new Date().toISOString();
      const updatedMessages = [];

      for (const message of messages) {
        const currentDeliveredStatus = message.delivered_status || {};

        // Only update if not already delivered to this user
        if (!currentDeliveredStatus[userId]) {
          currentDeliveredStatus[userId] = timestamp;

          await message.update({
            delivered_status: currentDeliveredStatus,
          });

          updatedMessages.push({
            id: message.id,
            deliveredAt: timestamp,
            deliveredTo: userId,
          });
        }
      }

      if (updatedMessages.length > 0) {
        // Emit delivery status to message senders
        const eventData = {
          conversationId,
          deliveredTo: userId,
          deliveredAt: timestamp,
          messages: updatedMessages,
        };

        this.io
          .to(`conversation:${conversationId}`)
          .emit("message:delivered", eventData);

        console.log(
          `[MessagingHandler] Marked ${updatedMessages.length} messages as delivered`
        );
      }
    } catch (error) {
      console.error(
        "[MessagingHandler] Error marking messages as delivered:",
        error
      );
    }
  }

  /**
   * Handle marking messages as read
   */
  async handleMarkAsRead(data, callback) {
    try {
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

      // Update read status for messages
      const messages = await Message.findAll({
        where: {
          id: { [Op.in]: messageIds },
          conversation_id: conversationId,
        },
      });

      for (const message of messages) {
        console.log(
          `[MessagingHandler] Processing message ${message.id} for read status update`
        );

        // Ensure read_status is properly parsed as an object
        let readStatus;
        try {
          const rawReadStatus = message.getDataValue("read_status");
          console.log(
            `[MessagingHandler] Raw read_status:`,
            rawReadStatus,
            typeof rawReadStatus
          );

          if (typeof rawReadStatus === "string") {
            readStatus = JSON.parse(rawReadStatus);
          } else if (
            typeof rawReadStatus === "object" &&
            rawReadStatus !== null
          ) {
            readStatus = rawReadStatus;
          } else {
            readStatus = {};
          }

          console.log(`[MessagingHandler] Parsed read_status:`, readStatus);
        } catch (e) {
          console.warn("Failed to parse read_status, using empty object:", e);
          readStatus = {};
        }

        readStatus[this.user.id] = new Date().toISOString();
        console.log(`[MessagingHandler] Updated read_status:`, readStatus);

        await message.update({ read_status: readStatus });
        console.log(
          `[MessagingHandler] Successfully updated message ${message.id}`
        );
      }

      // Notify all participants (including sender) about read status
      this.io.to(`conversation:${conversationId}`).emit("message:read", {
        userId: this.user.id,
        messageIds,
        conversationId,
        readAt: new Date().toISOString(),
      });

      this.sendSuccess(callback, { updatedCount: messages.length });

      logger.debug(
        `User ${this.user.id} marked ${messages.length} messages as read`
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
          {
            model: Message,
            as: "messages",
            limit: 1,
            order: [["created_at", "DESC"]],
            include: [
              {
                model: User,
                as: "sender",
                attributes: ["id", "username", "name"],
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
        order: [["last_message_at", "DESC"]],
      });

      // Calculate unread counts for each conversation based on opened_status
      const conversationIds = conversations.map((c) => c.id);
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

      // Format conversations
      const formattedConversations = conversations.map((conversation) => {
        const otherParticipant = conversation.participants.find(
          (p) => p.user_id !== this.user.id
        );
        const lastMessage = conversation.messages[0];

        return {
          id: conversation.id,
          otherParticipant: otherParticipant ? otherParticipant.user : null,
          lastMessage: lastMessage
            ? {
                id: lastMessage.id,
                content: lastMessage.content,
                timestamp: lastMessage.timestamp || lastMessage.created_at,
                sender: lastMessage.sender,
                isRead: lastMessage.read_status[this.user.id] ? true : false,
              }
            : null,
          updatedAt: conversation.updated_at,
          lastMessageAt: conversation.last_message_at,
          unread_count: unreadCountMap[conversation.id] || 0,
        };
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
