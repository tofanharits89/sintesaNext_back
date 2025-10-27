import { QueryTypes } from "sequelize";
import sequelize from '../../../../config/sequelize.js';
import { Message } from '../../../../models/index.js';
import logger from '../../../../config/logger.js';
import { decrementUnreadCount } from '../../../../utils/unreadCountManager.js';
import { validateMessageIds, validateUserId, validateConversationId } from '../simpleValidation.js';

export interface MessageReadResult {
  messageIds: string[];
  readAt: string;
}

/**
 * Handles message read status updates
 */
export class MessageReadHandler {
  /**
   * Mark messages as read
   */
  async markMessagesAsRead(
    messageIds: string[],
    conversationId: string,
    userId: string,
  ): Promise<MessageReadResult> {
    try {
      // Simple validation
      validateMessageIds(messageIds);
      validateConversationId(conversationId);
      validateUserId(userId);
      const readAt = new Date().toISOString();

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
      logger.error("Error marking messages as read:", error);
      throw error;
    }
  }

  /**
   * Mark messages as read for a user in a conversation (static)
   */
  static async markAsRead(conversationId: string, userId: string) {
    try {
      const timestamp = new Date().toISOString();

      // Bulk mark as read
      await sequelize.query(
        `
        UPDATE messages
        SET read_status = JSON_SET(
          COALESCE(CAST(read_status AS JSON), JSON_OBJECT()),
          '$."{userId}"',
          :ts
        )
        WHERE conversation_id = :convId
          AND sender_id <> :userId
          AND (
            read_status IS NULL
            OR read_status = ''
            OR JSON_EXTRACT(CAST(read_status AS JSON), '$."{userId}"') IS NULL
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
          AND (
            read_status IS NULL
            OR read_status = ''
            OR JSON_EXTRACT(CAST(read_status AS JSON), '$."{userId}"') IS NULL
          )
        `,
        { replacements: { convId: conversationId, userId } },
      ) as any[];

      const messageIds = Array.isArray(affectedMessages)
        ? affectedMessages.map((r: any) => r.id)
        : [];

      return {
        messageIds,
        timestamp,
      };
    } catch (error) {
      logger.error("Error marking messages as read (static):", error);
      throw error;
    }
  }

  /**
   * Get unread message IDs for a user in a conversation
   */
  async getUnreadMessageIds(conversationId: string, userId: string): Promise<string[]> {
    try {
      // Simple validation
      validateConversationId(conversationId);
      validateUserId(userId);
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
      logger.error("Error getting unread message IDs:", error);
      throw error;
    }
  }
}
