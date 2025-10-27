import { QueryTypes } from "sequelize";
import sequelize from '../../../../config/sequelize.js';
import { Message } from '../../../../models/index.js';
import logger from '../../../../config/logger.js';
import { decrementUnreadCount } from '../../../../utils/unreadCountManager.js';
import { validateMessageIds, validateUserId } from '../simpleValidation.js';

export interface MessageDeliveryResult {
  messageIds: string[];
  deliveredAt: string;
}

/**
 * Handles message delivery status updates
 */
export class MessageDeliveryHandler {
  /**
   * Mark messages as delivered
   */
  async markMessagesAsDelivered(messageIds: string[], userId: string): Promise<MessageDeliveryResult> {
    try {
      // Simple validation
      validateMessageIds(messageIds);
      validateUserId(userId);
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
      logger.error("Error marking messages as delivered:", error);
      throw error;
    }
  }

  /**
   * Mark messages as delivered for a user in a conversation (static)
   */
  static async markAsDelivered(conversationId: string, userId: string) {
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
          AND (
            delivered_status IS NULL
            OR delivered_status = ''
            OR JSON_EXTRACT(CAST(delivered_status AS JSON), '$."{userId}"') IS NULL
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
      logger.error("Error marking messages as delivered (static):", error);
      throw error;
    }
  }
}
