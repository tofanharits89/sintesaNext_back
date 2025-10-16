import { Op } from "sequelize";
import sequelize from "../../../config/sequelize.js";
import { Conversation, Message, ConversationParticipant, User } from "../../../models/index.js";
import { ParticipantRow, ConversationRow } from "../types/index.js";

export class ConversationRepository {
  async getUserConversations(userId: string): Promise<ParticipantRow[]> {
    return await (ConversationParticipant as any).findAll({
      where: { user_id: userId },
      attributes: ["conversation_id"],
      raw: true,
    });
  }

  async getConversationsWithPagination(
    conversationIds: string[],
    limit: number,
    cursor?: string,
  ): Promise<ConversationRow[]> {
    const where: any = { id: { [Op.in]: conversationIds } };
    if (cursor) where.last_message_at = { [Op.lt]: new Date(cursor) };

    return await (Conversation as any).findAll({
      attributes: ["id", "last_message_at", "updated_at"],
      where,
      order: [["last_message_at", "DESC"]],
      limit,
    });
  }

  async getOtherParticipants(
    conversationIds: string[],
    userId: string,
  ): Promise<Record<string, any>> {
    const partRows = await (ConversationParticipant as any).findAll({
      where: { conversation_id: { [Op.in]: conversationIds } },
      attributes: ["conversation_id", "user_id"],
      include: [{ model: User, as: "user", attributes: ["id", "username", "name", "role"] }],
    });

    const result: Record<string, any> = {};
    for (const row of partRows) {
      if ((row as any).user_id !== userId) {
        result[(row as any).conversation_id] = (row as any).user;
      }
    }
    return result;
  }

  async getLastMessages(conversationIds: string[]): Promise<Record<string, any>> {
    const [rows] = await (sequelize as any).query(
      `SELECT c.id AS conv_id, m.id AS msg_id, m.content AS msg_content,
              m.created_at AS msg_created_at, m.sender_type AS msg_sender_type,
              u.id AS sender_id, u.username AS sender_username, u.name AS sender_name
       FROM conversations c
       LEFT JOIN messages m ON m.id = c.last_message_id
       LEFT JOIN users u ON u.id = m.sender_id
       WHERE c.id IN (:convIds)`,
      { replacements: { convIds: conversationIds } },
    );

    const result: Record<string, any> = {};
    for (const r of rows as any[]) {
      if (r.msg_id) {
        result[r.conv_id] = {
          id: r.msg_id,
          content: r.msg_content,
          timestamp: r.msg_created_at,
          sender: { id: r.sender_id, username: r.sender_username, name: r.sender_name },
          senderType: r.msg_sender_type,
        };
      }
    }
    return result;
  }

  async getUnreadCounts(
    conversationIds: string[],
    userId: string,
  ): Promise<Record<string, number>> {
    try {
      const [rows] = await (sequelize as any).query(
        `SELECT conversation_id, unread_count FROM unread_counters
         WHERE user_id = :userId AND conversation_id IN (:convIds)`,
        { replacements: { userId, convIds: conversationIds } },
      );

      const result: Record<string, number> = {};
      (rows as any[]).forEach((r) => {
        result[r.conversation_id] = Math.max(0, Number(r.unread_count) || 0);
      });
      return result;
    } catch {
      const isPostgres =
        typeof (sequelize as any).getDialect === "function" &&
        (sequelize as any).getDialect() === "postgres";

      // Dialect-specific JSON key-missing check
      const readKeyMissingLiteral = isPostgres
        ? (sequelize as any).literal(`(read_status::jsonb ->> '${userId}') IS NULL`)
        : (sequelize as any).literal(
            `JSON_EXTRACT(CAST(read_status AS JSON), '$.\"${userId}\"') IS NULL`,
          );

      const unreadCounts = await (Message as any).findAll({
        attributes: [
          "conversation_id",
          [(sequelize as any).fn("COUNT", (sequelize as any).col("id")), "unread_count"],
        ],
        where: {
          conversation_id: { [Op.in]: conversationIds },
          recipient_id: userId,
          // boolean-safe across dialects
          is_deleted: false,
          [Op.or]: [{ read_status: null }, { read_status: {} }, readKeyMissingLiteral],
        },
        group: ["conversation_id"],
        raw: true,
      });

      const result: Record<string, number> = {};
      unreadCounts.forEach((item: any) => {
        result[item.conversation_id] = Math.max(0, parseInt(item.unread_count) || 0);
      });
      return result;
    }
  }
}
