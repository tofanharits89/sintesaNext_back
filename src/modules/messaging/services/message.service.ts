import { Op } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import crypto from "crypto";
import sequelize from '../../../config/sequelize.js';
import { Message, User } from '../../../models/index.js';
import logger from '../../../config/logger.js';
import { isAdmin } from '../../../utils/messagingShared.js';
import ErrorHandlingService from './errorHandling.service.js';
import { decrementUnreadCount } from '../../../utils/unreadCountManager.js';

/**
 * MessageService - Handles message creation, validation, and persistence (TypeScript port)
 * Behavior preserved from messageService.js
 */
export class MessageService {
  public errorHandler: any;

  constructor() {
    this.errorHandler = new ErrorHandlingService();
  }

  /**
   * Create a new message with atomic sequence generation
   */
  async createMessage(messageData: any) {
    const { conversationId, senderId, recipientId, content, senderRole, messageHash, clientTimestamp } =
      messageData || {};

    try {
      // Validate input data
      const contentError = this.errorHandler.validateMessageContent(content);
      if (contentError) throw contentError;

      const conversationError = this.errorHandler.validateConversationId(conversationId);
      if (conversationError) throw conversationError;

      const senderError = this.errorHandler.validateUserId(senderId);
      if (senderError) throw senderError;

      // Check for duplicate message
      if (messageHash) {
        const existingMessage = await this.findByHash(messageHash);
        if (existingMessage) {
          (logger as any).debug("Duplicate message detected", { messageHash });
          throw this.errorHandler.createError(
            this.errorHandler.errorCodes.DUPLICATE_MESSAGE,
            "Duplicate message detected",
            { messageHash, senderId },
          );
        }
      }

      // Create the message with atomic sequence generation
      const message: any = await (sequelize as any).transaction(async (t: any) => {
        const [results] = await (sequelize as any).query(
          `SELECT COALESCE(MAX(sequence), 0) + 1 as next_sequence \n           FROM messages \n           WHERE conversation_id = :conversationId`,
          { replacements: { conversationId }, transaction: t, type: (sequelize as any).QueryTypes.SELECT },
        );
        const sequence = (results as any).next_sequence;

        return await (Message as any).create(
          {
            id: uuidv4(),
            conversation_id: conversationId,
            sender_id: senderId,
            recipient_id: recipientId,
            sender_type: isAdmin(senderRole) ? "admin" : "user",
            content: (content as string).trim(),
            sequence,
            message_hash: messageHash,
            client_timestamp: clientTimestamp ? new Date(clientTimestamp) : null,
            read_status: { [senderId]: new Date().toISOString() },
          },
          { transaction: t },
        );
      });

      // Load message with sender info
      const fullMessage: any = await (Message as any).findByPk(message.id, {
        include: [{ model: User as any, as: "sender", attributes: ["id", "username", "name", "role"] }],
      });

      (logger as any).debug("Message created successfully", {
        messageId: message.id,
        conversationId,
        sequence: message.sequence,
      });

      return { message: fullMessage, isDuplicate: false };
    } catch (error: any) {
      if (error?.code) throw error;
      throw this.errorHandler.handleDatabaseError(error, "create message");
    }
  }

  /** Find message by hash */
  async findByHash(messageHash: any) {
    try {
      const msg = await (Message as any).findOne({
        where: { message_hash: messageHash },
        include: [{ model: User as any, as: "sender", attributes: ["id", "username", "name", "role"] }],
      });
      return msg;
    } catch (error: any) {
      (logger as any).error("Error finding message by hash:", error);
      return null;
    }
  }

  /** Mark messages as delivered for user */
  async markMessagesAsDelivered(messageIds: any[], userId: any) {
    try {
      const messageIdsError = this.errorHandler.validateMessageIds(messageIds);
      if (messageIdsError) throw messageIdsError;

      const userError = this.errorHandler.validateUserId(userId);
      if (userError) throw userError;

      const deliveredAt = new Date().toISOString();
      const [rowsForDelivery] = await (sequelize as any).query(
        `\n        SELECT id\n        FROM messages\n        WHERE id IN (:ids)\n          AND recipient_id = :userId\n          AND (\n            delivered_status IS NULL\n            OR delivered_status = ''\n            OR JSON_EXTRACT(CAST(delivered_status AS JSON), '$."${userId}"') IS NULL\n          )\n        `,
        { replacements: { ids: messageIds, userId } },
      );

      const idsNeedingDelivery = Array.isArray(rowsForDelivery) ? rowsForDelivery.map((r: any) => r.id) : [];
      if (idsNeedingDelivery.length > 0) {
        await (sequelize as any).query(
          `\n          UPDATE messages\n          SET delivered_status = JSON_SET(\n            COALESCE(CAST(delivered_status AS JSON), JSON_OBJECT()),\n            '$."${userId}"',\n            :ts\n          )\n          WHERE id IN (:ids)\n          `,
          { replacements: { ids: idsNeedingDelivery, ts: deliveredAt, userId } },
        );
      }

      return { messageIds: idsNeedingDelivery, deliveredAt };
    } catch (error: any) {
      if (error?.code) throw error;
      throw this.errorHandler.handleDatabaseError(error, "mark messages as delivered");
    }
  }

  /** Mark messages as read */
  async markMessagesAsRead(messageIds: any[], conversationId: any, userId: any) {
    try {
      const messageIdsError = this.errorHandler.validateMessageIds(messageIds);
      if (messageIdsError) throw messageIdsError;
      const conversationError = this.errorHandler.validateConversationId(conversationId);
      if (conversationError) throw conversationError;
      const userError = this.errorHandler.validateUserId(userId);
      if (userError) throw userError;

      const [rowsForRead] = await (sequelize as any).query(
        `\n        SELECT id\n        FROM messages\n        WHERE id IN (:ids)\n          AND conversation_id = :convId\n          AND (\n            read_status IS NULL\n            OR read_status = ''\n            OR JSON_EXTRACT(CAST(read_status AS JSON), '$."${userId}"') IS NULL\n          )\n        `,
        { replacements: { ids: messageIds, convId: conversationId, userId } },
      );

      const idsNeedingRead = Array.isArray(rowsForRead) ? rowsForRead.map((r: any) => r.id) : [];
      const readAt = new Date().toISOString();
      if (idsNeedingRead.length > 0) {
        await (sequelize as any).query(
          `\n          UPDATE messages\n          SET read_status = JSON_SET(\n            COALESCE(CAST(read_status AS JSON), JSON_OBJECT()),\n            '$."${userId}"',\n            :ts\n          )\n          WHERE id IN (:ids)\n            AND conversation_id = :convId\n          `,
          { replacements: { ids: idsNeedingRead, convId: conversationId, ts: readAt, userId } },
        );
        await decrementUnreadCount(conversationId, userId, idsNeedingRead.length);
      }
      return { messageIds: idsNeedingRead, readAt };
    } catch (error: any) {
      if (error?.code) throw error;
      throw this.errorHandler.handleDatabaseError(error, "mark messages as read");
    }
  }

  /** Mark messages as both delivered and read */
  async markMessagesAsDeliveredAndRead(messageIds: any[], conversationId: any, userId: any) {
    try {
      const messageIdsError = this.errorHandler.validateMessageIds(messageIds);
      if (messageIdsError) throw messageIdsError;
      const conversationError = this.errorHandler.validateConversationId(conversationId);
      if (conversationError) throw conversationError;
      const userError = this.errorHandler.validateUserId(userId);
      if (userError) throw userError;

      const timestamp = new Date().toISOString();

      const [rowsForDelivery] = await (sequelize as any).query(
        `\n        SELECT id\n        FROM messages\n        WHERE id IN (:ids)\n          AND conversation_id = :convId\n          AND recipient_id = :userId\n          AND (\n            delivered_status IS NULL\n            OR delivered_status = ''\n            OR JSON_EXTRACT(CAST(delivered_status AS JSON), '$."${userId}"') IS NULL\n          )\n        `,
        { replacements: { ids: messageIds, convId: conversationId, userId } },
      );

      const [rowsForRead] = await (sequelize as any).query(
        `\n        SELECT id\n        FROM messages\n        WHERE id IN (:ids)\n          AND conversation_id = :convId\n          AND (\n            read_status IS NULL\n            OR read_status = ''\n            OR JSON_EXTRACT(CAST(read_status AS JSON), '$."${userId}"') IS NULL\n          )\n        `,
        { replacements: { ids: messageIds, convId: conversationId, userId } },
      );

      const idsNeedingDelivery = Array.isArray(rowsForDelivery) ? rowsForDelivery.map((r: any) => r.id) : [];
      const idsNeedingRead = Array.isArray(rowsForRead) ? rowsForRead.map((r: any) => r.id) : [];

      if (idsNeedingDelivery.length > 0) {
        await (sequelize as any).query(
          `\n          UPDATE messages\n          SET delivered_status = JSON_SET(\n            COALESCE(CAST(delivered_status AS JSON), JSON_OBJECT()),\n            '$."${userId}"',\n            :ts\n          )\n          WHERE id IN (:ids)\n            AND conversation_id = :convId\n          `,
          { replacements: { ids: idsNeedingDelivery, convId: conversationId, ts: timestamp, userId } },
        );
      }

      if (idsNeedingRead.length > 0) {
        await (sequelize as any).query(
          `\n          UPDATE messages\n          SET read_status = JSON_SET(\n            COALESCE(CAST(read_status AS JSON), JSON_OBJECT()),\n            '$."${userId}"',\n            :ts\n          )\n          WHERE id IN (:ids)\n            AND conversation_id = :convId\n          `,
          { replacements: { ids: idsNeedingRead, convId: conversationId, ts: timestamp, userId } },
        );
        await decrementUnreadCount(conversationId, userId, idsNeedingRead.length);
      }

      return { deliveredMessageIds: idsNeedingDelivery, readMessageIds: idsNeedingRead, timestamp };
    } catch (error: any) {
      if (error?.code) throw error;
      throw this.errorHandler.handleDatabaseError(error, "mark messages as delivered and read");
    }
  }

  /** Get unread message IDs for conversation and user */
  async getUnreadMessageIds(conversationId: any, userId: any) {
    try {
      const conversationError = this.errorHandler.validateConversationId(conversationId);
      if (conversationError) throw conversationError;
      const userError = this.errorHandler.validateUserId(userId);
      if (userError) throw userError;

      const [unreadMessages] = await (sequelize as any).query(
        `\n        SELECT id\n        FROM messages\n        WHERE conversation_id = :convId\n          AND sender_id <> :userId\n          AND (\n            read_status IS NULL\n            OR read_status = ''\n            OR JSON_EXTRACT(CAST(read_status AS JSON), '$."${userId}"') IS NULL\n          )\n        ORDER BY sequence ASC\n        `,
        { replacements: { convId: conversationId, userId: String(userId) } },
      );

      const messageIds = Array.isArray(unreadMessages) ? unreadMessages.map((r: any) => r.id) : [];
      (logger as any).debug("Retrieved unread message IDs", { conversationId, userId, count: messageIds.length });
      return messageIds;
    } catch (error: any) {
      if (error?.code) throw error;
      throw this.errorHandler.handleDatabaseError(error, "get unread message IDs");
    }
  }

  /** Static: mark all delivered in conversation for user */
  static async markAsDelivered(conversationId: any, userId: any) {
    try {
      const timestamp = new Date().toISOString();
      await (sequelize as any).query(
        `\n        UPDATE messages\n        SET delivered_status = JSON_SET(\n          COALESCE(CAST(delivered_status AS JSON), JSON_OBJECT()),\n          '$."${userId}"',\n          :ts\n        )\n        WHERE conversation_id = :convId\n          AND sender_id <> :userId\n          AND (\n            delivered_status IS NULL\n            OR delivered_status = ''\n            OR JSON_EXTRACT(CAST(delivered_status AS JSON), '$."${userId}"') IS NULL\n          )\n        `,
        { replacements: { convId: conversationId, userId, ts: timestamp } },
      );

      const [affectedMessages] = await (sequelize as any).query(
        `\n        SELECT id\n        FROM messages\n        WHERE conversation_id = :convId\n          AND sender_id <> :userId\n          AND JSON_EXTRACT(CAST(delivered_status AS JSON), '$."${userId}"') = :ts\n        `,
        { replacements: { convId: conversationId, userId, ts: timestamp } },
      );
      const messageIds = Array.isArray(affectedMessages) ? affectedMessages.map((r: any) => r.id) : [];
      (logger as any).debug("Messages marked as delivered", { conversationId, userId, count: messageIds.length });
      return { messageIds, timestamp };
    } catch (error: any) {
      (logger as any).error("Error marking messages as delivered:", error);
      throw new Error("Failed to mark messages as delivered");
    }
  }

  /** Static: mark messages as read (all or list) */
  static async markAsRead(conversationId: any, userId: any, messageIds: any[] | null = null) {
    try {
      const timestamp = new Date().toISOString();
      let idsNeedingRead: any[] = [];
      if (messageIds && Array.isArray(messageIds)) {
        const [rowsForRead] = await (sequelize as any).query(
          `\n          SELECT id\n          FROM messages\n          WHERE id IN (:ids)\n            AND conversation_id = :convId\n            AND (\n              read_status IS NULL\n              OR read_status = ''\n              OR JSON_EXTRACT(CAST(read_status AS JSON), '$."${userId}"') IS NULL\n            )\n          `,
          { replacements: { ids: messageIds, convId: conversationId, userId } },
        );
        idsNeedingRead = Array.isArray(rowsForRead) ? rowsForRead.map((r: any) => r.id) : [];
      } else {
        const [rowsForRead] = await (sequelize as any).query(
          `\n          SELECT id\n          FROM messages\n          WHERE conversation_id = :convId\n            AND sender_id <> :userId\n            AND (\n              read_status IS NULL\n              OR read_status = ''\n              OR JSON_EXTRACT(CAST(read_status AS JSON), '$."${userId}"') IS NULL\n            )\n          `,
          { replacements: { convId: conversationId, userId } },
        );
        idsNeedingRead = Array.isArray(rowsForRead) ? rowsForRead.map((r: any) => r.id) : [];
      }

      if (idsNeedingRead.length > 0) {
        await (sequelize as any).query(
          `\n          UPDATE messages\n          SET read_status = JSON_SET(\n            COALESCE(CAST(read_status AS JSON), JSON_OBJECT()),\n            '$."${userId}"',\n            :ts\n          )\n          WHERE id IN (:ids)\n            AND conversation_id = :convId\n          `,
          { replacements: { ids: idsNeedingRead, convId: conversationId, ts: timestamp, userId } },
        );
      }

      (logger as any).debug("Messages marked as read", { conversationId, userId, count: idsNeedingRead.length });
      return { messageIds: idsNeedingRead, timestamp };
    } catch (error: any) {
      (logger as any).error("Error marking messages as read:", error);
      throw new Error("Failed to mark messages as read");
    }
  }

  /** Static: generate message hash */
  static generateMessageHash(content: any, senderId: any, clientTimestamp: any) {
    const data = `${content}:${senderId}:${clientTimestamp || Date.now()}`;
    return crypto.createHash("sha256").update(data).digest("hex").substring(0, 32);
  }

  /** Static: validate message content */
  static validateContent(content: any) {
    if (!content || typeof content !== "string") {
      return { valid: false, error: "Message content is required" } as any;
    }
    const trimmed = content.trim();
    if (trimmed.length === 0) return { valid: false, error: "Message content cannot be empty" } as any;
    if (trimmed.length > 5000) return { valid: false, error: "Message content too long (max 5000 characters)" } as any;
    return { valid: true, content: trimmed } as any;
  }

  /** Static: format message for client */
  static formatMessageData(message: any, tempId: any = null) {
    return {
      id: message.id,
      content: message.content,
      timestamp: message.created_at,
      sender: message.sender,
      senderType: message.sender_type,
      conversationId: message.conversation_id,
      sequence: message.sequence,
      tempId,
    };
  }
}

export default MessageService;
