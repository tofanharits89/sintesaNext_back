import { QueryTypes } from "sequelize";
import sequelize from "../../../config/sequelize.js";
import { Message, Conversation, User, ConversationParticipant } from "../../../models/index.js";

export class MessageRepository {
  /**
   * Find message by ID
   */
  async findById(id: string) {
    return await (Message as any).findByPk(id, {
      include: [
        { model: User, as: "sender", attributes: ["id", "username", "name", "role"] }
      ]
    });
  }

  /**
   * Find recent duplicate messages
   */
  async findRecentDuplicates(
    conversationId: string,
    senderId: string,
    content: string,
    timeWindowMs: number = 2000
  ) {
    const twoSecondsAgo = new Date(Date.now() - timeWindowMs);
    const rows = await (sequelize as any).query(
      `SELECT id FROM messages
       WHERE conversation_id = ?
       AND sender_id = ?
       AND content = ?
       AND created_at > ?
       LIMIT 1`,
      {
        replacements: [conversationId, senderId, content.trim(), twoSecondsAgo],
        type: QueryTypes.SELECT,
      }
    );
    return rows as any[];
  }

  /**
   * Get next sequence number for conversation
   */
  async getNextSequence(conversationId: string, transaction?: any) {
    const [results] = await (sequelize as any).query(
      `SELECT COALESCE(MAX(sequence), 0) + 1 as next_sequence
       FROM messages
       WHERE conversation_id = :conversationId`,
      {
        replacements: { conversationId },
        transaction,
        type: QueryTypes.SELECT,
      }
    );
    return (results as any).next_sequence;
  }

  /**
   * Create new message
   */
  async create(messageData: any, transaction?: any) {
    return await (Message as any).create(messageData, { transaction });
  }

  /**
   * Update conversation metadata after message
   */
  async updateConversationAfterMessage(
    conversationId: string,
    messageId: string,
    transaction?: any
  ) {
    return await (Conversation as any).update(
      {
        last_message_at: new Date(),
        last_message_id: messageId,
        updated_at: new Date(),
      },
      {
        where: { id: conversationId },
        transaction,
      }
    );
  }
}
