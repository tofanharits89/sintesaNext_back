import logger from "../../config/logger.js";
import ErrorHandlingService from "./errorHandlingService.js";
import { SOCKET_EVENTS } from "../../shared/socket-events.js";

/**
 * NotificationService - Handles message broadcasting and notifications
 * Extracted from MessagingHandler for better separation of concerns
 */
export class NotificationService {
  constructor(io) {
    this.io = io;
    this.errorHandler = new ErrorHandlingService();
  }

  /**
   * Broadcast new message to conversation participants
   * @param {string} conversationId - Conversation ID
   * @param {Object} messageData - Message data to broadcast
   * @param {string} senderId - Sender user ID (to exclude from broadcast)
   * @returns {Promise<void>}
   */
  async broadcastNewMessage(conversationId, messageData, senderId) {
    try {
      const roomName = `conversation:${conversationId}`;

      // Emit to all users in the conversation room except sender
      this.io.to(roomName).except(senderId).emit(SOCKET_EVENTS.MESSAGE_RECEIVED, {
        success: true,
        data: messageData,
      });

      logger.debug("New message broadcasted", {
        conversationId,
        messageId: messageData.id,
        senderId,
      });
    } catch (error) {
      logger.error("Error broadcasting new message:", error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Broadcast conversation created event
   * @param {Object} conversation - Conversation object
   * @param {Array} participants - Array of participant user objects
   * @returns {Promise<void>}
   */
  async broadcastConversationCreated(conversation, participants) {
    try {
      const conversationData = {
        id: conversation.id,
        participants,
        createdAt: conversation.created_at,
      };

      // Notify all participants
      participants.forEach((participant) => {
        this.io.to(participant.id).emit(SOCKET_EVENTS.CONVERSATION_CREATED, {
          success: true,
          data: conversationData,
        });
      });

      logger.debug("Conversation created event broadcasted", {
        conversationId: conversation.id,
        participantCount: participants.length,
      });
    } catch (error) {
      logger.error("Error broadcasting conversation created:", error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Broadcast message delivered status
   * @param {number} conversationId - Conversation ID
   * @param {Array} messageIds - Array of message IDs
   * @param {number} userId - User ID
   * @param {string} deliveredAt - Delivery timestamp
   */
  async broadcastMessageDelivered(conversationId, messageIds, userId, deliveredAt) {
    try {
      this.io.to(`conversation:${conversationId}`).emit(SOCKET_EVENTS.MESSAGE_DELIVERED, {
        userId,
        messageIds,
        conversationId,
        deliveredAt,
      });

      logger.debug(
        `Broadcasted delivery status for ${messageIds.length} messages to conversation ${conversationId}`,
      );
    } catch (error) {
      logger.error("Error broadcasting message delivered status:", error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Broadcast messages read event
   * @param {string} conversationId - Conversation ID
   * @param {Array} messageIds - Array of read message IDs
   * @param {string} userId - User who read the messages
   * @param {string} timestamp - Read timestamp
   * @returns {Promise<void>}
   */
  async broadcastMessagesRead(conversationId, messageIds, userId, timestamp) {
    try {
      if (messageIds.length === 0) return;

      const roomName = `conversation:${conversationId}`;

      this.io.to(roomName).emit(SOCKET_EVENTS.MESSAGES_READ, {
        success: true,
        data: {
          conversationId,
          messageIds,
          userId,
          timestamp,
        },
      });

      logger.debug("Messages read event broadcasted", {
        conversationId,
        messageCount: messageIds.length,
        userId,
      });
    } catch (error) {
      logger.error("Error broadcasting messages read:", error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Broadcast typing start event
   * @param {string} conversationId - Conversation ID
   * @param {string} userId - User who started typing
   * @param {Object} userInfo - User information
   * @returns {Promise<void>}
   */
  async broadcastTypingStart(conversationId, userId, userInfo) {
    try {
      const roomName = `conversation:${conversationId}`;

      // Emit to all users in the conversation room except the typer
      this.io
        .to(roomName)
        .except(userId)
        .emit(SOCKET_EVENTS.TYPING_START, {
          success: true,
          data: {
            conversationId,
            user: userInfo,
            timestamp: new Date().toISOString(),
          },
        });

      logger.debug("Typing start broadcasted", {
        conversationId,
        userId,
      });
    } catch (error) {
      logger.error("Error broadcasting typing start:", error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Broadcast typing stop event
   * @param {string} conversationId - Conversation ID
   * @param {string} userId - User who stopped typing
   * @param {Object} userInfo - User information
   * @returns {Promise<void>}
   */
  async broadcastTypingStop(conversationId, userId, userInfo) {
    try {
      const roomName = `conversation:${conversationId}`;

      // Emit to all users in the conversation room except the typer
      this.io
        .to(roomName)
        .except(userId)
        .emit(SOCKET_EVENTS.TYPING_STOP, {
          success: true,
          data: {
            conversationId,
            user: userInfo,
            timestamp: new Date().toISOString(),
          },
        });

      logger.debug("Typing stop broadcasted", {
        conversationId,
        userId,
      });
    } catch (error) {
      logger.error("Error broadcasting typing stop:", error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Notify user about new message when they're not in the conversation room
   * @param {string} recipientId - Recipient user ID
   * @param {Object} messageData - Message data
   * @param {Object} conversationInfo - Conversation information
   * @returns {Promise<void>}
   */
  async notifyUserNewMessage(recipientId, messageData, conversationInfo) {
    try {
      // Send direct notification to user
      this.io.to(recipientId).emit(SOCKET_EVENTS.NEW_MESSAGE_NOTIFICATION, {
        success: true,
        data: {
          message: messageData,
          conversation: conversationInfo,
          timestamp: new Date().toISOString(),
        },
      });

      logger.debug("New message notification sent", {
        recipientId,
        messageId: messageData.id,
        conversationId: conversationInfo.id,
      });
    } catch (error) {
      logger.error("Error sending new message notification:", error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Check if recipient is present in conversation room
   * @param {string} conversationId - Conversation ID
   * @param {string} recipientId - Recipient user ID
   * @returns {Promise<boolean>} True if recipient is in room
   */
  async isRecipientInRoom(conversationId, recipientId) {
    try {
      const roomName = `conversation:${conversationId}`;
      const room = this.io.sockets.adapter.rooms.get(roomName);

      if (!room) {
        return false;
      }

      // Check if recipient socket is in the room
      const recipientSockets = await this.io.in(recipientId).fetchSockets();

      for (const socket of recipientSockets) {
        if (room.has(socket.id)) {
          return true;
        }
      }

      return false;
    } catch (error) {
      logger.error("Error checking recipient presence in room:", error);
      return false;
    }
  }

  /**
   * Get socket instance for a user
   * @param {string} userId - User ID
   * @returns {Promise<Object|null>} Socket instance if found
   */
  async getUserSocket(userId) {
    try {
      const sockets = await this.io.in(userId).fetchSockets();
      return sockets.length > 0 ? sockets[0] : null;
    } catch (error) {
      logger.error("Error getting user socket:", error);
      return null;
    }
  }

  /**
   * Join user to conversation room
   * @param {Object} socket - Socket instance
   * @param {string} conversationId - Conversation ID
   * @returns {Promise<void>}
   */
  async joinConversationRoom(socket, conversationId) {
    try {
      const roomName = `conversation:${conversationId}`;
      await socket.join(roomName);

      logger.debug("User joined conversation room", {
        userId: socket.userId,
        conversationId,
        socketId: socket.id,
      });
    } catch (error) {
      logger.error("Error joining conversation room:", error);
      throw error;
    }
  }

  /**
   * Leave user from conversation room
   * @param {Object} socket - Socket instance
   * @param {string} conversationId - Conversation ID
   * @returns {Promise<void>}
   */
  async leaveConversationRoom(socket, conversationId) {
    try {
      const roomName = `conversation:${conversationId}`;
      await socket.leave(roomName);

      logger.debug("User left conversation room", {
        userId: socket.userId,
        conversationId,
        socketId: socket.id,
      });
    } catch (error) {
      logger.error("Error leaving conversation room:", error);
      throw error;
    }
  }

  /**
   * Broadcast user presence change in conversation
   * @param {string} conversationId - Conversation ID
   * @param {string} userId - User ID
   * @param {boolean} isOnline - Online status
   * @returns {Promise<void>}
   */
  async broadcastPresenceChange(conversationId, userId, isOnline) {
    try {
      const roomName = `conversation:${conversationId}`;

      this.io
        .to(roomName)
        .except(userId)
        .emit(SOCKET_EVENTS.USER_PRESENCE_CHANGED, {
          success: true,
          data: {
            conversationId,
            userId,
            isOnline,
            timestamp: new Date().toISOString(),
          },
        });

      logger.debug("Presence change broadcasted", {
        conversationId,
        userId,
        isOnline,
      });
    } catch (error) {
      logger.error("Error broadcasting presence change:", error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Send success response to socket
   * @param {Object} socket - Socket instance
   * @param {string} event - Event name
   * @param {Object} data - Response data
   * @param {string} [message] - Success message
   * @returns {void}
   */
  sendSuccess(socket, event, data = {}, message = "Success") {
    try {
      socket.emit(event, {
        success: true,
        message,
        data,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error("Error sending success response:", error);
    }
  }

  /**
   * Send error response to socket
   * @param {Object} socket - Socket instance
   * @param {string} event - Event name
   * @param {string} message - Error message
   * @param {string} [code] - Error code
   * @param {Object} [details] - Error details
   * @returns {void}
   */
  sendError(socket, event, message, code = "UNKNOWN_ERROR", details = {}) {
    try {
      socket.emit(event, {
        success: false,
        error: {
          message,
          code,
          details,
        },
        timestamp: new Date().toISOString(),
      });

      logger.warn("Error response sent", {
        userId: socket.userId,
        event,
        message,
        code,
      });
    } catch (error) {
      logger.error("Error sending error response:", error);
    }
  }

  /**
   * Send error response
   * @param {Function} callback - Socket callback function
   * @param {string} message - Error message
   * @param {number} code - Error code (optional)
   */
  sendError(callback, message, code = 400) {
    if (typeof callback === "function") {
      callback({
        success: false,
        error: {
          message,
          code,
        },
      });
    }
  }

  /**
   * Broadcast message read status
   * @param {number} conversationId - Conversation ID
   * @param {Array} messageIds - Array of message IDs
   * @param {number} userId - User ID
   */
  async broadcastMessagesRead(conversationId, messageIds, userId) {
    try {
      const readAt = new Date().toISOString();

      this.io.to(`conversation:${conversationId}`).emit(SOCKET_EVENTS.MESSAGE_READ, {
        userId,
        messageIds,
        conversationId,
        readAt,
      });

      logger.debug(
        `Broadcasted read status for ${messageIds.length} messages to conversation ${conversationId}`,
      );
    } catch (error) {
      logger.error("Error broadcasting message read status:", error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Broadcast typing start event
   * @param {number} conversationId - Conversation ID
   * @param {number} userId - User ID
   * @param {Object} socket - Socket instance (to exclude sender)
   */
  async broadcastTypingStart(conversationId, userId, socket) {
    try {
      socket.to(`conversation:${conversationId}`).emit(SOCKET_EVENTS.TYPING_START, {
        userId,
        conversationId,
        timestamp: new Date().toISOString(),
      });

      logger.debug(`Broadcasted typing start for user ${userId} in conversation ${conversationId}`);
    } catch (error) {
      logger.error("Error broadcasting typing start:", error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Broadcast typing stop event
   * @param {number} conversationId - Conversation ID
   * @param {number} userId - User ID
   * @param {Object} socket - Socket instance (to exclude sender)
   */
  async broadcastTypingStop(conversationId, userId, socket) {
    try {
      socket.to(`conversation:${conversationId}`).emit(SOCKET_EVENTS.TYPING_STOP, {
        userId,
        conversationId,
        timestamp: new Date().toISOString(),
      });

      logger.debug(`Broadcasted typing stop for user ${userId} in conversation ${conversationId}`);
    } catch (error) {
      logger.error("Error broadcasting typing stop:", error);
      // Don't throw - this is best effort
    }
  }
}

export default NotificationService;
