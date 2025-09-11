import { Op } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import sequelize from "../../config/sequelize.js";
import { Message, User } from "../../models/index.js";
import logger from "../../config/logger.js";
import { isAdmin } from "../../utils/messagingShared.js";
import ErrorHandlingService from "./errorHandlingService.js";
import { decrementUnreadCount } from "../../utils/unreadCountManager.js";

/**
 * MessageService - Handles message creation, validation, and persistence
 * Extracted from MessagingHandler for better separation of concerns
 */
export class MessageService {
  constructor() {
    this.errorHandler = new ErrorHandlingService();
  }
  /**
   * Create a new message with atomic sequence generation
   * @param {Object} messageData - Message data
   * @param {string} messageData.conversationId - Conversation ID
   * @param {string} messageData.senderId - Sender user ID
   * @param {string} messageData.recipientId - Recipient user ID
   * @param {string} messageData.content - Message content
   * @param {string} messageData.senderRole - Sender role
   * @param {string} [messageData.messageHash] - Message hash for deduplication
   * @param {Date} [messageData.clientTimestamp] - Client timestamp
   * @returns {Promise<Object>} Created message with sender info
   */
  async createMessage(messageData) {
    const {
      conversationId,
      senderId,
      recipientId,
      content,
      senderRole,
      messageHash,
      clientTimestamp
    } = messageData;

    try {
      // Validate input data
      const contentError = this.errorHandler.validateMessageContent(content);
      if (contentError) {
        throw contentError;
      }

      const conversationError = this.errorHandler.validateConversationId(conversationId);
      if (conversationError) {
        throw conversationError;
      }

      const senderError = this.errorHandler.validateUserId(senderId);
      if (senderError) {
        throw senderError;
      }

      // Check for duplicate message
      if (messageHash) {
        const existingMessage = await this.findByHash(messageHash);
        if (existingMessage) {
          logger.debug('Duplicate message detected', { messageHash });
          throw this.errorHandler.createError(
            this.errorHandler.errorCodes.DUPLICATE_MESSAGE,
            'Duplicate message detected',
            { messageHash, senderId }
          );
        }
      }

      // Create the message with atomic sequence generation
      const message = await sequelize.transaction(async (t) => {
        // Get next sequence number atomically
        const [results] = await sequelize.query(
          `SELECT COALESCE(MAX(sequence), 0) + 1 as next_sequence 
           FROM messages 
           WHERE conversation_id = :conversationId`,
          { 
            replacements: { conversationId }, 
            transaction: t,
            type: sequelize.QueryTypes.SELECT 
          }
        );
        
        const sequence = results.next_sequence;
        
        // Create message with sequence
        return await Message.create({
          id: uuidv4(),
          conversation_id: conversationId,
          sender_id: senderId,
          recipient_id: recipientId,
          sender_type: isAdmin(senderRole) ? "admin" : "user",
          content: content.trim(),
          sequence,
          message_hash: messageHash,
          client_timestamp: clientTimestamp ? new Date(clientTimestamp) : null,
          read_status: { [senderId]: new Date().toISOString() },
        }, { transaction: t });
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

      logger.debug('Message created successfully', { 
        messageId: message.id, 
        conversationId,
        sequence: message.sequence 
      });

      return {
        message: fullMessage,
        isDuplicate: false
      };
    } catch (error) {
      if (error.code) {
        // Already a standardized error
        throw error;
      }
      // Handle database errors
      throw this.errorHandler.handleDatabaseError(error, 'create message');
    }
  }

  /**
   * Find message by hash for deduplication
   * @param {string} messageHash - Message hash
   * @returns {Promise<Object|null>} Message if found
   */
  async findByHash(messageHash) {
    try {
      const message = await Message.findOne({ 
        where: { message_hash: messageHash },
        include: [
          {
            model: User,
            as: "sender",
            attributes: ["id", "username", "name", "role"],
          },
        ],
      });
      return message;
    } catch (error) {
      logger.error('Error finding message by hash:', error);
      return null;
    }
  }

  /**
   * Mark messages as delivered
   * @param {Array} messageIds - Array of message IDs
   * @param {number} userId - User ID
   * @returns {Promise<Object>} Result with updated message IDs
   */
  async markMessagesAsDelivered(messageIds, userId) {
    try {
      // Validate input data
      const messageIdsError = this.errorHandler.validateMessageIds(messageIds);
      if (messageIdsError) {
        throw messageIdsError;
      }

      const userError = this.errorHandler.validateUserId(userId);
      if (userError) {
        throw userError;
      }

      const deliveredAt = new Date().toISOString();
      
      // Find messages that need delivery status update
      const [rowsForDelivery] = await sequelize.query(
        `
        SELECT id
        FROM messages
        WHERE id IN (:ids)
          AND recipient_id = :userId
          AND (
            delivered_status IS NULL
            OR delivered_status = ''
            OR JSON_EXTRACT(CAST(delivered_status AS JSON), '$."${userId}"') IS NULL
          )
        `,
        { replacements: { ids: messageIds, userId } }
      );
      
      const idsNeedingDelivery = Array.isArray(rowsForDelivery) 
        ? rowsForDelivery.map(r => r.id) 
        : [];
      
      if (idsNeedingDelivery.length > 0) {
        await sequelize.query(
          `
          UPDATE messages
          SET delivered_status = JSON_SET(
            COALESCE(CAST(delivered_status AS JSON), JSON_OBJECT()),
            '$."${userId}"',
            :ts
          )
          WHERE id IN (:ids)
          `,
          {
            replacements: {
              ids: idsNeedingDelivery,
              ts: deliveredAt,
              userId
            }
          }
        );
      }
      
      return {
        messageIds: idsNeedingDelivery,
        deliveredAt
      };
    } catch (error) {
      if (error.code) {
        throw error;
      }
      throw this.errorHandler.handleDatabaseError(error, 'mark messages as delivered');
    }
  }

  /**
   * Mark messages as read
   * @param {Array} messageIds - Array of message IDs
   * @param {number} conversationId - Conversation ID
   * @param {number} userId - User ID
   * @returns {Promise<Object>} Result with updated message IDs
   */
  async markMessagesAsRead(messageIds, conversationId, userId) {
    try {
      // Validate input data
      const messageIdsError = this.errorHandler.validateMessageIds(messageIds);
      if (messageIdsError) {
        throw messageIdsError;
      }

      const conversationError = this.errorHandler.validateConversationId(conversationId);
      if (conversationError) {
        throw conversationError;
      }

      const userError = this.errorHandler.validateUserId(userId);
      if (userError) {
        throw userError;
      }

      // Find messages that need read status update
      const [rowsForRead] = await sequelize.query(
        `
        SELECT id
        FROM messages
        WHERE id IN (:ids)
          AND conversation_id = :convId
          AND (
            read_status IS NULL
            OR read_status = ''
            OR JSON_EXTRACT(CAST(read_status AS JSON), '$."${userId}"') IS NULL
          )
        `,
        { replacements: { ids: messageIds, convId: conversationId, userId } }
      );
      
      const idsNeedingRead = Array.isArray(rowsForRead) 
        ? rowsForRead.map(r => r.id) 
        : [];
      
      const readAt = new Date().toISOString();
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
              ts: readAt,
              userId
            }
          }
        );
        
        // Decrement unread count in unread_counters table
        await decrementUnreadCount(userId, conversationId, idsNeedingRead.length);
      }
      
      return {
        messageIds: idsNeedingRead,
        readAt
      };
    } catch (error) {
      if (error.code) {
        throw error;
      }
      throw this.errorHandler.handleDatabaseError(error, 'mark messages as read');
    }
  }

  /**
   * Mark messages as both delivered and read (bulk operation)
   * @param {Array} messageIds - Array of message IDs
   * @param {number} conversationId - Conversation ID
   * @param {number} userId - User ID
   * @returns {Promise<Object>} Result with updated message IDs
   */
  async markMessagesAsDeliveredAndRead(messageIds, conversationId, userId) {
    try {
      // Validate input data
      const messageIdsError = this.errorHandler.validateMessageIds(messageIds);
      if (messageIdsError) {
        throw messageIdsError;
      }

      const conversationError = this.errorHandler.validateConversationId(conversationId);
      if (conversationError) {
        throw conversationError;
      }

      const userError = this.errorHandler.validateUserId(userId);
      if (userError) {
        throw userError;
      }

      const timestamp = new Date().toISOString();
      
      // Find messages that need delivery status update
      const [rowsForDelivery] = await sequelize.query(
        `
        SELECT id
        FROM messages
        WHERE id IN (:ids)
          AND conversation_id = :convId
          AND recipient_id = :userId
          AND (
            delivered_status IS NULL
            OR delivered_status = ''
            OR JSON_EXTRACT(CAST(delivered_status AS JSON), '$."${userId}"') IS NULL
          )
        `,
        { replacements: { ids: messageIds, convId: conversationId, userId } }
      );
      
      // Find messages that need read status update
      const [rowsForRead] = await sequelize.query(
        `
        SELECT id
        FROM messages
        WHERE id IN (:ids)
          AND conversation_id = :convId
          AND (
            read_status IS NULL
            OR read_status = ''
            OR JSON_EXTRACT(CAST(read_status AS JSON), '$."${userId}"') IS NULL
          )
        `,
        { replacements: { ids: messageIds, convId: conversationId, userId } }
      );
      
      const idsNeedingDelivery = Array.isArray(rowsForDelivery) 
        ? rowsForDelivery.map(r => r.id) 
        : [];
      const idsNeedingRead = Array.isArray(rowsForRead) 
        ? rowsForRead.map(r => r.id) 
        : [];
      
      // Update delivery status
      if (idsNeedingDelivery.length > 0) {
        await sequelize.query(
          `
          UPDATE messages
          SET delivered_status = JSON_SET(
            COALESCE(CAST(delivered_status AS JSON), JSON_OBJECT()),
            '$."${userId}"',
            :ts
          )
          WHERE id IN (:ids)
            AND conversation_id = :convId
          `,
          {
            replacements: {
              ids: idsNeedingDelivery,
              convId: conversationId,
              ts: timestamp,
              userId
            }
          }
        );
      }
      
      // Update read status
      if (idsNeedingRead.length > 0) {
        await sequelize.query(
          `
          UPDATE messages
          SET read_status = JSON_SET(
            COALESCE(CAST(read_status AS JSON), JSON_OBJECT()),
            '$."{userId}"',
            :ts
          )
          WHERE id IN (:ids)
            AND conversation_id = :convId
          `,
          {
            replacements: {
              ids: idsNeedingRead,
              convId: conversationId,
              ts: timestamp,
              userId
            }
          }
        );
        
        // Decrement unread count in unread_counters table
        await decrementUnreadCount(userId, conversationId, idsNeedingRead.length);
      }
      
      return {
        deliveredMessageIds: idsNeedingDelivery,
        readMessageIds: idsNeedingRead,
        timestamp
      };
    } catch (error) {
      if (error.code) {
        throw error;
      }
      throw this.errorHandler.handleDatabaseError(error, 'mark messages as delivered and read');
    }
  }

  /**
   * Get unread message IDs for a conversation and user
   * @param {string} conversationId - Conversation ID
   * @param {string} userId - User ID
   * @returns {Promise<Array>} Array of unread message IDs
   */
  async getUnreadMessageIds(conversationId, userId) {
    try {
      const conversationError = this.errorHandler.validateConversationId(conversationId);
      if (conversationError) {
        throw conversationError;
      }

      const userError = this.errorHandler.validateUserId(userId);
      if (userError) {
        throw userError;
      }

      // Get unread message IDs for this user in the conversation
      const [unreadMessages] = await sequelize.query(
        `
        SELECT id
        FROM messages
        WHERE conversation_id = :convId
          AND sender_id <> :userId
          AND (
            read_status IS NULL
            OR read_status = ''
            OR JSON_EXTRACT(CAST(read_status AS JSON), '$.\"{userId}\"') IS NULL
          )
        ORDER BY sequence ASC
        `,
        { replacements: { convId: conversationId, userId } }
      );

      const messageIds = Array.isArray(unreadMessages)
        ? unreadMessages.map((r) => r.id)
        : [];

      logger.debug('Retrieved unread message IDs', {
        conversationId,
        userId,
        count: messageIds.length
      });

      return messageIds;
    } catch (error) {
      if (error.code) {
        throw error;
      }
      throw this.errorHandler.handleDatabaseError(error, 'get unread message IDs');
    }
  }

  /**
   * Mark messages as delivered for a user
   * @param {string} conversationId - Conversation ID
   * @param {string} userId - User ID
   * @returns {Promise<Array>} Array of affected message IDs
   */
  static async markAsDelivered(conversationId, userId) {
    try {
      const timestamp = new Date().toISOString();

      // Bulk mark as delivered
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
        { replacements: { convId: conversationId, userId, ts: timestamp } },
      );

      // Fetch affected message IDs
      const [affectedMessages] = await sequelize.query(
        `
        SELECT id
        FROM messages
        WHERE conversation_id = :convId
          AND sender_id <> :userId
          AND JSON_EXTRACT(CAST(delivered_status AS JSON), '$."${userId}"') = :ts
        `,
        { replacements: { convId: conversationId, userId, ts: timestamp } },
      );

      const messageIds = Array.isArray(affectedMessages)
        ? affectedMessages.map((r) => r.id)
        : [];

      logger.debug('Messages marked as delivered', { 
        conversationId, 
        userId, 
        count: messageIds.length 
      });

      return { messageIds, timestamp };
    } catch (error) {
      logger.error('Error marking messages as delivered:', error);
      throw new Error('Failed to mark messages as delivered');
    }
  }

  /**
   * Mark messages as read for a user
   * @param {string} conversationId - Conversation ID
   * @param {string} userId - User ID
   * @param {Array} [messageIds] - Specific message IDs to mark (optional)
   * @returns {Promise<Array>} Array of affected message IDs
   */
  static async markAsRead(conversationId, userId, messageIds = null) {
    try {
      const timestamp = new Date().toISOString();
      let idsNeedingRead = [];

      if (messageIds && Array.isArray(messageIds)) {
        // Mark specific messages as read
        const [rowsForRead] = await sequelize.query(
          `
          SELECT id
          FROM messages
          WHERE id IN (:ids)
            AND conversation_id = :convId
            AND (
              read_status IS NULL
              OR read_status = ''
              OR JSON_EXTRACT(CAST(read_status AS JSON), '$."{userId}"') IS NULL
            )
          `,
          { replacements: { ids: messageIds, convId: conversationId, userId } },
        );
        idsNeedingRead = Array.isArray(rowsForRead) ? rowsForRead.map((r) => r.id) : [];
      } else {
        // Mark all unread messages as read
        const [rowsForRead] = await sequelize.query(
          `
          SELECT id
          FROM messages
          WHERE conversation_id = :convId
            AND sender_id <> :userId
            AND (
              read_status IS NULL
              OR read_status = ''
              OR JSON_EXTRACT(CAST(read_status AS JSON), '$."{userId}"') IS NULL
            )
          `,
          { replacements: { convId: conversationId, userId } },
        );
        idsNeedingRead = Array.isArray(rowsForRead) ? rowsForRead.map((r) => r.id) : [];
      }

      if (idsNeedingRead.length > 0) {
        await sequelize.query(
          `
          UPDATE messages
          SET read_status = JSON_SET(
            COALESCE(CAST(read_status AS JSON), JSON_OBJECT()),
            '$."{userId}"',
            :ts
          )
          WHERE id IN (:ids)
            AND conversation_id = :convId
          `,
          {
            replacements: {
              ids: idsNeedingRead,
              convId: conversationId,
              ts: timestamp,
              userId,
            },
          },
        );
      }

      logger.debug('Messages marked as read', { 
        conversationId, 
        userId, 
        count: idsNeedingRead.length 
      });

      return { messageIds: idsNeedingRead, timestamp };
    } catch (error) {
      logger.error('Error marking messages as read:', error);
      throw new Error('Failed to mark messages as read');
    }
  }

  /**
   * Generate message hash for deduplication
   * @param {string} content - Message content
   * @param {string} senderId - Sender ID
   * @param {number} [clientTimestamp] - Client timestamp
   * @returns {string} Message hash
   */
  static generateMessageHash(content, senderId, clientTimestamp) {
    const crypto = require('crypto');
    const data = `${content}:${senderId}:${clientTimestamp || Date.now()}`;
    return crypto.createHash('sha256').update(data).digest('hex').substring(0, 32);
  }

  /**
   * Validate message content
   * @param {string} content - Message content
   * @returns {Object} Validation result
   */
  static validateContent(content) {
    if (!content || typeof content !== 'string') {
      return { valid: false, error: 'Message content is required' };
    }

    const trimmedContent = content.trim();
    if (trimmedContent.length === 0) {
      return { valid: false, error: 'Message content cannot be empty' };
    }

    if (trimmedContent.length > 5000) {
      return { valid: false, error: 'Message content too long (max 5000 characters)' };
    }

    return { valid: true, content: trimmedContent };
  }

  /**
   * Format message data for client response
   * @param {Object} message - Message object
   * @param {string} [tempId] - Temporary ID for optimistic updates
   * @returns {Object} Formatted message data
   */
  static formatMessageData(message, tempId = null) {
    return {
      id: message.id,
      content: message.content,
      timestamp: message.created_at,
      sender: message.sender,
      senderType: message.sender_type,
      conversationId: message.conversation_id,
      sequence: message.sequence,
      tempId, // echo client temp id for optimistic reconciliation
    };
  }
}

export default MessageService;