import { v4 as uuidv4 } from "uuid";
import sequelize from "../../../config/sequelize.js";
import { QueryTypes, Op } from "sequelize";
import { Message, Conversation, ConversationParticipant, User } from "../../../models/index.js";
import logger from "../../../config/logger.js";
import { initializeUnreadCounters, incrementUnreadCount } from "../../../utils/unreadCountManager.js";

export interface CreateMessageOptions {
  content: string;
  senderId: string;
  recipientId?: string | null;
  conversationId?: string | null;
  senderRole: string;
  clientTimestamp?: Date;
  tempId?: string;
  messageHash?: string;
}

export interface MessageResult {
  id: string;
  content: string;
  timestamp: Date;
  conversationId: string;
  sender: any;
  recipient: any | null;
  senderType: string;
  tempId?: string;
  sequence: number;
  isDuplicate?: boolean;
  isNewConversation?: boolean;
}

export class MessageService {
  /**
   * Create a new message (replicates the working logic from the previous domain service)
   */
  async createMessage(options: CreateMessageOptions): Promise<MessageResult> {
    const {
      content,
      senderId,
      recipientId,
      conversationId,
      senderRole,
      clientTimestamp,
      tempId,
      messageHash,
    } = options;

    if (!content?.trim()) throw new Error("Message content cannot be empty");
    if (!recipientId && !conversationId) throw new Error("Either recipientId or conversationId is required");

    let actualConversationId = conversationId || null;
    let actualRecipientId = recipientId || null;
    const isNewConversation = !conversationId;

    // Find or create conversation by participants
    if (!conversationId && recipientId) {
      // Try existing conversation with both users
      const existing = await (ConversationParticipant as any).findAll({
        attributes: ["conversation_id"],
        where: { user_id: { [Op.in]: [senderId, recipientId] } },
        group: ["conversation_id"],
        having: (sequelize as any).literal("COUNT(DISTINCT user_id) = 2"),
        raw: true,
      });
      if (existing.length > 0) {
        actualConversationId = (existing as any)[0].conversation_id;
      } else {
        const convId = uuidv4();
        const conv = await (Conversation as any).create({
          id: convId,
          participant1_id: senderId,
          participant2_id: recipientId,
        });
        await (ConversationParticipant as any).bulkCreate([
          {
            id: uuidv4(),
            conversation_id: conv.id,
            user_id: senderId,
            user_type: ["super_admin", "co_admin"].includes(senderRole) ? "admin" : "user",
          },
          {
            id: uuidv4(),
            conversation_id: conv.id,
            user_id: recipientId,
            user_type: "user",
          },
        ]);
        actualConversationId = conv.id;
      }
      actualRecipientId = recipientId;
    } else if (conversationId && !recipientId) {
      // Look up the other participant in this conversation
      const participants = await (ConversationParticipant as any).findAll({
        attributes: ["user_id"],
        where: { conversation_id: conversationId },
        raw: true,
      });

      // Find the participant that isn't the sender
      const otherParticipant = participants.find((p: any) => p.user_id !== senderId);
      if (otherParticipant) {
        actualRecipientId = otherParticipant.user_id;
      }
    }

    if (!actualConversationId || !actualRecipientId) {
      throw new Error("Could not determine conversation or recipient");
    }

    // Deduplicate by message_hash or recent duplicate
    let finalHash = messageHash || null;
    if (!finalHash) {
      const data = `${content}:${senderId}:${clientTimestamp?.getTime?.() || Date.now()}`;
      const crypto = await import("node:crypto");
      finalHash = crypto.createHash("sha256").update(data).digest("hex").substring(0, 32);
    }

    if (finalHash) {
      const existing = await (Message as any).findOne({ where: { message_hash: finalHash } });
      if (existing) {
        const full = await (Message as any).findByPk(existing.id, {
          include: [{ model: User, as: "sender", attributes: ["id", "username", "name", "role"] }],
        });
        return {
          id: (full as any).id,
          content: (full as any).content,
          timestamp: (full as any).created_at,
          conversationId: (full as any).conversation_id,
          sender: (full as any).sender,
          recipient: null,
          senderType: (full as any).sender_type,
          tempId,
          sequence: (full as any).sequence,
          isDuplicate: true,
        };
      }
    }

    // Create the message in a transaction with atomic sequence generation
    const newMessage = await (sequelize as any).transaction(async (t: any) => {
      const [res] = await (sequelize as any).query(
        `SELECT COALESCE(MAX(sequence), 0) + 1 as next_sequence FROM messages WHERE conversation_id = :conversationId`,
        { replacements: { conversationId: actualConversationId }, transaction: t, type: QueryTypes.SELECT },
      );
      const sequence = (res as any).next_sequence;

      const created = await (Message as any).create(
        {
          id: uuidv4(),
          conversation_id: actualConversationId,
          sender_id: senderId,
          recipient_id: actualRecipientId,
          sender_type: ["super_admin", "co_admin"].includes(senderRole) ? "admin" : "user",
          content: content.trim(),
          sequence,
          message_hash: finalHash,
          client_timestamp: clientTimestamp || null,
          read_status: { [senderId]: new Date().toISOString() },
        },
        { transaction: t },
      );

      await (Conversation as any).update(
        { last_message_at: (created as any).created_at, last_message_id: (created as any).id, updated_at: new Date() },
        { where: { id: actualConversationId }, transaction: t },
      );

      return created;
    });

    // Maintain denormalized unread counters (best-effort)
    try {
      await initializeUnreadCounters(actualConversationId, senderId, actualRecipientId);
      await incrementUnreadCount(actualConversationId, actualRecipientId, 1);
    } catch { }

    const fullMessage = await (Message as any).findByPk((newMessage as any).id, {
      include: [{ model: User, as: "sender", attributes: ["id", "username", "name", "role"] }],
    });

    return {
      id: (fullMessage as any).id,
      content: (fullMessage as any).content,
      timestamp: (fullMessage as any).created_at,
      conversationId: actualConversationId,
      sender: (fullMessage as any).sender,
      recipient: { id: actualRecipientId },
      senderType: (fullMessage as any).sender_type,
      tempId,
      sequence: (fullMessage as any).sequence,
      isNewConversation,
    };
  }
}

export default MessageService;
