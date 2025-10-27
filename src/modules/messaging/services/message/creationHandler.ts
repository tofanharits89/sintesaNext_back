import { v4 as uuidv4 } from "uuid";
import { Op, QueryTypes, Transaction } from "sequelize";
import sequelize from '../../../../config/sequelize.js';
import { Message, User } from '../../../../models/index.js';
import logger from '../../../../config/logger.js';
import { isAdmin } from '../../../../utils/messagingShared.js';
import { validateMessageContent, validateConversationId, validateUserId } from '../simpleValidation.js';

export interface MessageData {
  conversationId: string;
  senderId: string;
  recipientId: string;
  content: string;
  senderRole: string;
  messageHash?: string;
  clientTimestamp?: Date;
}

export interface MessageCreationResult {
  message: any;
  isDuplicate: boolean;
}

/**
 * Handles message creation with duplicate detection
 */
export class MessageCreationHandler {
  /**
   * Create a new message with atomic sequence generation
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
      // Simple validation using standard errors
      validateMessageContent(content);
      validateConversationId(conversationId);
      validateUserId(senderId);
      // Check for duplicate message by hash
      if (messageHash) {
        const existingMessage = await this.findByHash(messageHash);
        if (existingMessage) {
          logger.debug("Duplicate message detected by hash", { messageHash });
          return {
            message: existingMessage,
            isDuplicate: true,
          };
        }
      }

      // Check for potential duplicates with same content and sender within last 5 minutes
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
            fiveMinutesAgo,
          },
          type: QueryTypes.SELECT,
        },
      ) as any[];

      if (potentialDuplicates && potentialDuplicates.length > 0) {
        const duplicate = potentialDuplicates[0];
        logger.debug("Potential duplicate message detected", {
          duplicateId: duplicate.id,
          senderId,
        });
        const existingMessage = await this.findById(duplicate.id);
        if (existingMessage) {
          return {
            message: existingMessage,
            isDuplicate: true,
          };
        }
      }

      // Create the message with atomic sequence generation
      const message = await sequelize.transaction(async (t: Transaction) => {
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

        // Determine sender_type
        const senderType = isAdmin(senderRole) ? "admin" : "user";

        const newMessage = await (Message as any).create(
          {
            id: uuidv4(),
            conversation_id: conversationId,
            sender_id: senderId,
            recipient_id: recipientId,
            sender_type: senderType,
            content: content.trim(),
            sequence,
            message_hash: messageHash || null,
            client_timestamp: clientTimestamp || null,
            read_status: { [senderId]: new Date().toISOString() },
          },
          { transaction: t },
        );

        return newMessage;
      });

      // Get full message with sender info
      const fullMessage = await this.findById(message.id);

      return {
        message: fullMessage,
        isDuplicate: false,
      };
    } catch (error) {
      logger.error("Error creating message:", error);
      throw error;
    }
  }

  /**
   * Find message by ID
   */
  private async findById(id: string) {
    return await (Message as any).findByPk(id, {
      include: [
        { model: User, as: "sender", attributes: ["id", "username", "name", "role"] },
      ],
    });
  }

  /**
   * Find message by hash
   */
  private async findByHash(messageHash: string) {
    return await (Message as any).findOne({
      where: { message_hash: messageHash },
      include: [
        { model: User, as: "sender", attributes: ["id", "username", "name", "role"] },
      ],
    });
  }
}
