import { Op, QueryTypes } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import crypto from "crypto";
import sequelize from '../../../config/sequelize.js';
import { Message, User } from '../../../models/index.js';
import logger from '../../../config/logger.js';
import { isAdmin } from '../../../utils/messagingShared.js';
import ErrorHandlingService, { StandardizedError } from './errorHandlingService.js';
import { decrementUnreadCount } from '../../../utils/unreadCountManager.js';

/**
 * Message creation data interface
 */
export interface MessageData {
  conversationId: string;
  senderId: string;
  recipientId: string;
  content: string;
  senderRole: string;
  messageHash?: string;
  clientTimestamp?: Date;
}

/**
 * Message creation result interface
 */
export interface MessageCreationResult {
  message: any; // Message model instance
  isDuplicate: boolean;
}

/**
 * Message delivery result interface
 */
export interface MessageDeliveryResult {
  messageIds: string[];
  deliveredAt: string;
}

/**
 * Message read result interface
 */
export interface MessageReadResult {
  messageIds: string[];
  readAt: string;
}

/**
 * Bulk message status result interface
 */
export interface BulkMessageStatusResult {
  deliveredMessageIds: string[];
  readMessageIds: string[];
  timestamp: string;
}

/**
 * Static method result interface
 */
export interface StaticMessageResult {
  messageIds: string[];
  timestamp: string;
}

/**
 * Content validation result interface
 */
export interface ContentValidationResult {
  valid: boolean;
  error?: string;
  content?: string;
}

/**
 * Formatted message data interface
 */
export interface FormattedMessageData {
  id: string;
  content: string;
  timestamp: Date;
  sender: any;
  senderType: string;
  conversationId: string;
  sequence: number;
  tempId?: string | null;
}

/**
 * MessageService - Handles message creation, validation, and persistence
 * Extracted from MessagingHandler for better separation of concerns
 */
export class MessageService {
  private errorHandler: ErrorHandlingService;

  constructor() {
    this.errorHandler = new ErrorHandlingService();
  }

  /**
   * Create a new message with atomic sequence generation
   * @param messageData - Message data
   * @returns Created message with sender info
   */
  async createMessage(messageData: MessageData): Promise<MessageCreationResult> {
    const {
      conversationId,
      senderId,
      recipientId,
      content,
      senderRole,
      messageHash,
      clientTimestamp,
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

      // Check for duplicate message by hash
      if (messageHash) {
        const existingMessage = await this.findByHash(messageHash);
        if (existingMessage) {
          logger.debug("Duplicate message detected by hash", { messageHash });
          throw this.errorHandler.createError(
            this.errorHandler.errorCodes.DUPLICATE_MESSAGE,
            "Duplicate message detected",
            { messageHash, senderId },
          );
        }
      }

      // Additional check: Look for potential duplicates with same content and sender within last 5 minutes
      // This catches cases where different message hashes are generated for the same logical message
      const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
      const [potentialDuplicates] = await sequelize.query(
        `SELECT id, message_hash, created_at 
         FROM messages 
         WHERE conversation_id = :conversationId 
           AND sender_id = :senderId 
           AND content = :content
           AND created_at > :fiveMinutesAgo
         ORDER BY created_at DESC 
         LIMIT 1`,
        {
          replacements: { 
            conversationId, 
            senderId, 
            content: content.trim(), 
            fiveMinutesAgo 
          },
          type: QueryTypes.SELECT,
        },
      ) as any[];

      if (potentialDuplicates && potentialDuplicates.length > 0) {
        const duplicate = potentialDuplicates[0];
        logger.debug("Potential duplicate message detected by content and time", { 
          duplicateId: duplicate.id,
          senderId,
          content: content.trim(),
          timeDiff: Date.now() - new Date(duplicate.created_at).getTime()
        });
        throw this.errorHandler.createError(
          this.errorHandler.errorCodes.DUPLICATE_MESSAGE,
          "Duplicate message detected (similar message sent recently)",
          { duplicateId: duplicate.id, senderId, content: content.trim() },
        );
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
            type: QueryTypes.SELECT,
          },
        ) as any[];

        const sequence = results.next_sequence;

        // Fix: Determine sender_type consistently by checking the user's actual role from database
        // This prevents duplicate messages with different sender types
        let consistentSenderType: "user" | "admin" = "user"; // default
        try {
          // Get the user's actual role from database to ensure consistency
          const [userResults] = await sequelize.query(
            `SELECT role FROM users WHERE id = :senderId LIMIT 1`,
            {
              replacements: { senderId },
              transaction: t,
              type: QueryTypes.SELECT,
            },
          ) as any[];
          
          if (userResults && userResults.length > 0) {
            const userRole = userResults[0].role;
            consistentSenderType = isAdmin(userRole) ? "admin" : "user";
          } else {
            // Fallback to provided senderRole if user not found
            consistentSenderType = isAdmin(senderRole) ? "admin" : "user";
          }
        } catch (error) {
          // If database query fails, fall back to provided senderRole
          consistentSenderType = isAdmin(senderRole) ? "admin" : "user";
        }

        // Create message with consistent sender_type
        return await Message.create(
          {
            id: uuidv4(),
            conversation_id: conversationId,
            sender_id: senderId,
            recipient_id: recipientId,
            sender_type: consistentSenderType,
            content: content.trim(),
            timestamp: new Date(),
            sequence,
            message_hash: messageHash,
            client_timestamp: clientTimestamp ? new Date(clientTimestamp) : null,
            read_status: { [senderId]: new Date().toISOString() },
          },
          { transaction: t },
        );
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

      logger.debug("Message created successfully", {
        messageId: message.id,
        conversationId,
        sequence: message.sequence,
        senderId,
        senderType: message.sender_type,
        contentLength: content.length,
        messageHash: messageHash || 'none'
      });

      return {
        message: fullMessage,
        isDuplicate: false,
      };
    } catch (error) {
      if ((error as StandardizedError).code) {
        // Already a standardized error
        throw error;
      }
      // Handle database errors
      throw this.errorHandler.handleDatabaseError(error, "create message");
    }
  }

  /**
   * Find message by hash for deduplication
   * @param messageHash - Message hash
   * @returns Message if found
   */
  async findByHash(messageHash: string): Promise<any | null> {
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
      logger.error("Error finding message by hash:", error);
      return null;
    }
  }

  /**
   * Mark messages as delivered
   * @param messageIds - Array of message IDs
   * @param userId - User ID
   * @returns Result with updated message IDs
   */
  async markMessagesAsDelivered(messageIds: string[], userId: string): Promise<MessageDeliveryResult> {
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
            OR JSON_EXTRACT(CAST(delivered_status AS JSON), '$."{userId}"') IS NULL
          )
        `,
        { replacements: { ids: messageIds, userId } },
      ) as any[];

      const idsNeedingDelivery = Array.isArray(rowsForDelivery)
        ? rowsForDelivery.map((r: any) => r.id)
        : [];

      if (idsNeedingDelivery.length > 0) {
        await sequelize.query(
          `
          UPDATE messages
          SET delivered_status = JSON_SET(
            COALESCE(CAST(delivered_status AS JSON), JSON_OBJECT()),
            '$."{userId}"',
            :ts
          )
          WHERE id IN (:ids)
          `,
          {
            replacements: {
              ids: idsNeedingDelivery,
              ts: deliveredAt,
              userId,
            },
          },
        );
      }

      return {
        messageIds: idsNeedingDelivery,
        deliveredAt,
      };
    } catch (error) {
      if ((error as StandardizedError).code) {
        throw error;
      }
      throw this.errorHandler.handleDatabaseError(error, "mark messages as delivered");
    }
  }

  /**
   * Mark messages as read
   * @param messageIds - Array of message IDs
   * @param conversationId - Conversation ID
   * @param userId - User ID
   * @returns Result with updated message IDs
   */
  async markMessagesAsRead(
    messageIds: string[],
    conversationId: string,
    userId: string
  ): Promise<MessageReadResult> {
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
            OR JSON_EXTRACT(CAST(read_status AS JSON), '$."{userId}"') IS NULL
          )
        `,
        { replacements: { ids: messageIds, convId: conversationId, userId } },
      ) as any[];

      const idsNeedingRead = Array.isArray(rowsForRead) ? rowsForRead.map((r: any) => r.id) : [];

      const readAt = new Date().toISOString();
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
              ts: readAt,
              userId,
            },
          },
        );

        // Decrement unread count in unread_counters table
        await decrementUnreadCount(conversationId, userId, idsNeedingRead.length);
      }

      return {
        messageIds: idsNeedingRead,
        readAt,
      };
    } catch (error) {
      if ((error as StandardizedError).code) {
        throw error;
      }
      throw this.errorHandler.handleDatabaseError(error, "mark messages as read");
    }
  }

  /**
   * Mark messages as both delivered and read (bulk operation)
   * @param messageIds - Array of message IDs
   * @param conversationId - Conversation ID
   * @param userId - User ID
   * @returns Result with updated message IDs
   */
  async markMessagesAsDeliveredAndRead(
    messageIds: string[],
    conversationId: string,
    userId: string
  ): Promise<BulkMessageStatusResult> {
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
            OR JSON_EXTRACT(CAST(delivered_status AS JSON), '$."{userId}"') IS NULL
          )
        `,
        { replacements: { ids: messageIds, convId: conversationId, userId } },
      ) as any[];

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
            OR JSON_EXTRACT(CAST(read_status AS JSON), '$."{userId}"') IS NULL
          )
        `,
        { replacements: { ids: messageIds, convId: conversationId, userId } },
      ) as any[];

      const idsNeedingDelivery = Array.isArray(rowsForDelivery)
        ? rowsForDelivery.map((r: any) => r.id)
        : [];
      const idsNeedingRead = Array.isArray(rowsForRead) ? rowsForRead.map((r: any) => r.id) : [];

      // Update delivery status
      if (idsNeedingDelivery.length > 0) {
        await sequelize.query(
          `
          UPDATE messages
          SET delivered_status = JSON_SET(
            COALESCE(CAST(delivered_status AS JSON), JSON_OBJECT()),
            '$."{userId}"',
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
              userId,
            },
          },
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
              userId,
            },
          },
        );

        // Decrement unread count in unread_counters table
        await decrementUnreadCount(conversationId, userId, idsNeedingRead.length);
      }

      return {
        deliveredMessageIds: idsNeedingDelivery,
        readMessageIds: idsNeedingRead,
        timestamp,
      };
    } catch (error) {
      if ((error as StandardizedError).code) {
        throw error;
      }
      throw this.errorHandler.handleDatabaseError(error, "mark messages as delivered and read");
    }
  }

  /**
   * Get unread message IDs for a conversation and user
   * @param conversationId - Conversation ID
   * @param userId - User ID
   * @returns Array of unread message IDs
   */
  async getUnreadMessageIds(conversationId: string, userId: string): Promise<string[]> {
    try {
      const conversationError = this.errorHandler.validateConversationId(conversationId);
      if (conversationError) {
        throw conversationError;
      }

      const userError = this.errorHandler.validateUserId(userId);
      if (userError) {
        throw userError;
      }

      // Get unread message IDs for this user in the conversation (dialect-aware)
      const isPostgres =
        typeof (sequelize as any).getDialect === "function" &&
        (sequelize as any).getDialect() === "postgres";
      const sql = isPostgres
        ? `
        SELECT id
        FROM messages
        WHERE conversation_id = :convId
          AND sender_id <> :userId
          AND (
            read_status IS NULL
            OR NOT (read_status::jsonb ? :userId)
          )
        ORDER BY sequence ASC
        `
        : `
        SELECT id
        FROM messages
        WHERE conversation_id = :convId
          AND sender_id <> :userId
          AND (
            read_status IS NULL
            OR read_status = ''
            OR JSON_EXTRACT(CAST(read_status AS JSON), '$."${userId}"') IS NULL
          )
        ORDER BY sequence ASC
        `;
      const [unreadMessages] = (await sequelize.query(sql, {
        replacements: { convId: conversationId, userId: userId.toString() },
      })) as any[];

      const messageIds = Array.isArray(unreadMessages) ? unreadMessages.map((r: any) => r.id) : [];

      logger.debug("Retrieved unread message IDs", {
        conversationId,
        userId,
        count: messageIds.length,
      });

      return messageIds;
    } catch (error) {
      if ((error as StandardizedError).code) {
        throw error;
      }
      throw this.errorHandler.handleDatabaseError(error, "get unread message IDs");
    }
  }

  /**
   * Mark messages as delivered for a user
   * @param conversationId - Conversation ID
   * @param userId - User ID
   * @returns Array of affected message IDs
   */
  static async markAsDelivered(conversationId: string, userId: string): Promise<StaticMessageResult> {
    try {
      const timestamp = new Date().toISOString();

      // Bulk mark as delivered
      await sequelize.query(
        `
        UPDATE messages
        SET delivered_status = JSON_SET(
          COALESCE(CAST(delivered_status AS JSON), JSON_OBJECT()),
          '$."{userId}"',
          :ts
        )
        WHERE conversation_id = :convId
          AND sender_id <> :userId
          AND (
            delivered_status IS NULL
            OR delivered_status = ''
            OR JSON_EXTRACT(CAST(delivered_status AS JSON), '$."{userId}"') IS NULL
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
          AND JSON_EXTRACT(CAST(delivered_status AS JSON), '$."{userId}"') = :ts
        `,
        { replacements: { convId: conversationId, userId, ts: timestamp } },
      ) as any[];

      const messageIds = Array.isArray(affectedMessages) ? affectedMessages.map((r: any) => r.id) : [];

      logger.debug("Messages marked as delivered", {
        conversationId,
        userId,
        count: messageIds.length,
      });

      return { messageIds, timestamp };
    } catch (error) {
      logger.error("Error marking messages as delivered:", error);
      throw new Error("Failed to mark messages as delivered");
    }
  }

  /**
   * Mark messages as read for a user
   * @param conversationId - Conversation ID
   * @param userId - User ID
   * @param messageIds - Specific message IDs to mark (optional)
   * @returns Array of affected message IDs
   */
  static async markAsRead(
    conversationId: string,
    userId: string,
    messageIds: string[] | null = null
  ): Promise<StaticMessageResult> {
    try {
      const timestamp = new Date().toISOString();
      let idsNeedingRead: string[] = [];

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
        ) as any[];
        idsNeedingRead = Array.isArray(rowsForRead) ? rowsForRead.map((r: any) => r.id) : [];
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
        ) as any[];
        idsNeedingRead = Array.isArray(rowsForRead) ? rowsForRead.map((r: any) => r.id) : [];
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

      logger.debug("Messages marked as read", {
        conversationId,
        userId,
        count: idsNeedingRead.length,
      });

      return { messageIds: idsNeedingRead, timestamp };
    } catch (error) {
      logger.error("Error marking messages as read:", error);
      throw new Error("Failed to mark messages as read");
    }
  }

  /**
   * Generate message hash for deduplication
   * @param content - Message content
   * @param senderId - Sender ID
   * @param clientTimestamp - Client timestamp
   * @returns Message hash
   */
  static generateMessageHash(content: string, senderId: string, clientTimestamp?: number): string {
    const data = `${content}:${senderId}:${clientTimestamp || Date.now()}`;
    return crypto.createHash("sha256").update(data).digest("hex").substring(0, 32);
  }

  /**
   * Validate message content
   * @param content - Message content
   * @returns Validation result
   */
  static validateContent(content: any): ContentValidationResult {
    if (!content || typeof content !== "string") {
      return { valid: false, error: "Message content is required" };
    }

    const trimmedContent = content.trim();
    if (trimmedContent.length === 0) {
      return { valid: false, error: "Message content cannot be empty" };
    }

    if (trimmedContent.length > 5000) {
      return { valid: false, error: "Message content too long (max 5000 characters)" };
    }

    return { valid: true, content: trimmedContent };
  }

  /**
   * Format message data for client response
   * @param message - Message object
   * @param tempId - Temporary ID for optimistic updates
   * @returns Formatted message data
   */
  static formatMessageData(message: any, tempId: string | null = null): FormattedMessageData {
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