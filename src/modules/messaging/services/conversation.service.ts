import { Op } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import sequelize from '../../../config/sequelize.js';
import { Conversation, User, Message } from '../../../models/index.js';
import logger from '../../../config/logger.js';
import { isAdmin } from '../../../utils/messagingShared.js';

/**
 * ConversationService - Handles conversation management and participant validation (TypeScript port)
 * Behavior preserved from conversationService.js
 */
export class ConversationService {
  public errorHandler: any;

  constructor() {
    // Kept for parity with JS version (even if unused by static methods)
    this.errorHandler = null;
  }

  /**
   * Find or create a conversation between two users
   */
  static async findOrCreateConversation(senderId: any, recipientId: any, senderRole: any) {
    try {
      // Try to find existing conversation
      let conversation: any = await this.findExistingConversation(senderId, recipientId);
      if (conversation) {
        (logger as any).debug("Found existing conversation", { conversationId: conversation.id, senderId, recipientId });
        return conversation;
      }

      // Create new conversation
      conversation = await this.createNewConversation(senderId, recipientId, senderRole);
      (logger as any).debug("Created new conversation", { conversationId: conversation.id, senderId, recipientId });
      return conversation;
    } catch (error: any) {
      (logger as any).error("Error finding or creating conversation:", error);
      throw new Error("Failed to find or create conversation");
    }
  }

  /**
   * Find existing conversation between two users
   */
  static async findExistingConversation(senderId: any, recipientId: any) {
    try {
      const conversation = await (Conversation as any).findOne({
        where: {
          [Op.or]: [
            { [Op.and]: [{ user1_id: senderId }, { user2_id: recipientId }] },
            { [Op.and]: [{ user1_id: recipientId }, { user2_id: senderId }] },
          ],
        },
        include: [
          { model: User as any, as: "user1", attributes: ["id", "username", "name", "role"] },
          { model: User as any, as: "user2", attributes: ["id", "username", "name", "role"] },
        ],
      });
      return conversation;
    } catch (error: any) {
      (logger as any).error("Error finding existing conversation:", error);
      return null;
    }
  }

  /**
   * Create a new conversation between two users
   */
  static async createNewConversation(senderId: any, recipientId: any, senderRole: any) {
    try {
      // Validate required IDs
      if (!senderId || !recipientId) {
        throw new Error('Both senderId and recipientId are required');
      }

      // Determine user order (admin first for consistency)
      let user1Id: any, user2Id: any;
      if (isAdmin(senderRole)) {
        user1Id = senderId;
        user2Id = recipientId;
      } else {
        const recipient: any = await (User as any).findByPk(recipientId, { attributes: ["role"] });
        if (recipient && isAdmin(recipient.role)) {
          user1Id = recipientId;
          user2Id = senderId;
        } else {
          user1Id = senderId;
          user2Id = recipientId;
        }
      }

      const conversation = await (Conversation as any).create({
        id: uuidv4(),
        user1_id: user1Id,
        user2_id: user2Id,
        last_message_at: new Date(),
        unread_count_user1: 0,
        unread_count_user2: 0,
      });

      // Load conversation with user details
      const fullConversation = await (Conversation as any).findByPk((conversation as any).id, {
        include: [
          { model: User as any, as: "user1", attributes: ["id", "username", "name", "role"] },
          { model: User as any, as: "user2", attributes: ["id", "username", "name", "role"] },
        ],
      });

      return fullConversation;
    } catch (error: any) {
      (logger as any).error("Error creating new conversation:", error);
      throw new Error("Failed to create conversation");
    }
  }

  /**
   * Validate if user can participate in conversation
   */
  static async validateParticipant(conversationId: any, userId: any) {
    try {
      const conversation = await (Conversation as any).findOne({
        where: { id: conversationId, [Op.or]: [{ user1_id: userId }, { user2_id: userId }] },
      });
      return !!conversation;
    } catch (error: any) {
      (logger as any).error("Error validating participant:", error);
      return false;
    }
  }

  /** Get conversation participants */
  static async getParticipants(conversationId: any) {
    try {
      const conversation = await (Conversation as any).findByPk(conversationId, {
        include: [
          { model: User as any, as: "user1", attributes: ["id", "username", "name", "role"] },
          { model: User as any, as: "user2", attributes: ["id", "username", "name", "role"] },
        ],
      });
      if (!conversation) return [];
      return [conversation.user1, conversation.user2].filter(Boolean);
    } catch (error: any) {
      (logger as any).error("Error getting conversation participants:", error);
      return [];
    }
  }

  /**
   * Update conversation denormalized fields after message
   */
  static async updateAfterMessage(conversationId: any, senderId: any, content: any) {
    try {
      const conversation: any = await (Conversation as any).findByPk(conversationId);
      if (!conversation) throw new Error("Conversation not found");

      const isUser1Sender = conversation.user1_id === senderId;
      const updateData: any = {
        last_message_at: new Date(),
        last_message_content: (content as string).substring(0, 255),
      };

      if (isUser1Sender) {
        updateData.unread_count_user2 = (sequelize as any).literal("unread_count_user2 + 1");
      } else {
        updateData.unread_count_user1 = (sequelize as any).literal("unread_count_user1 + 1");
      }

      await conversation.update(updateData);
      (logger as any).debug("Conversation updated after message", { conversationId, senderId, isUser1Sender });
    } catch (error: any) {
      (logger as any).error("Error updating conversation after message:", error);
      throw new Error("Failed to update conversation");
    }
  }

  /**
   * Decrement unread count for user
   */
  static async decrementUnreadCount(conversationId: any, userId: any, count: number = 1) {
    try {
      const conversation: any = await (Conversation as any).findByPk(conversationId);
      if (!conversation) return;

      const isUser1 = conversation.user1_id === userId;
      const updateData: any = {};
      if (isUser1) {
        updateData.unread_count_user1 = Math.max(0, (conversation.unread_count_user1 || 0) - count);
      } else {
        updateData.unread_count_user2 = Math.max(0, (conversation.unread_count_user2 || 0) - count);
      }
      await conversation.update(updateData);
      (logger as any).debug("Unread count decremented", { conversationId, userId, count, isUser1 });
    } catch (error: any) {
      (logger as any).error("Error decrementing unread count:", error);
    }
  }

  /**
   * Get conversations list for a user with pagination
   */
  static async getConversationsList(userId: any, options?: { page?: number; limit?: number }) {
    try {
      const page = options?.page ?? 1;
      const limit = options?.limit ?? 20;
      const offset = (page - 1) * limit;

      const { count, rows } = await (Conversation as any).findAndCountAll({
        where: { [Op.or]: [{ user1_id: userId }, { user2_id: userId }] },
        include: [
          { model: User as any, as: "user1", attributes: ["id", "username", "name", "role"] },
          { model: User as any, as: "user2", attributes: ["id", "username", "name", "role"] },
        ],
        order: [["last_message_at", "DESC"]],
        limit,
        offset,
      });

      const conversationsWithMessages = await Promise.all(
        (rows as any[]).map(async (conv: any) => {
          const lastMessage = await (Message as any).findOne({
            where: { conversation_id: conv.id },
            include: [{ model: User as any, as: "sender", attributes: ["id", "username", "name", "role"] }],
            order: [["sequence", "DESC"]],
          });
          return this.formatConversationForList(conv, lastMessage, userId);
        }),
      );

      return {
        conversations: conversationsWithMessages,
        pagination: {
          page,
          limit,
          total: count,
          totalPages: Math.ceil(count / limit),
          hasNext: page < Math.ceil(count / limit),
          hasPrev: page > 1,
        },
      };
    } catch (error: any) {
      (logger as any).error("Error getting conversations list:", error);
      throw new Error("Failed to get conversations list");
    }
  }

  /**
   * Format conversation for list display
   */
  static formatConversationForList(conversation: any, lastMessage: any, currentUserId: any) {
    const isUser1 = conversation.user1_id === currentUserId;
    const otherUser = isUser1 ? conversation.user2 : conversation.user1;
    const unreadCount = isUser1 ? conversation.unread_count_user1 : conversation.unread_count_user2;

    return {
      id: conversation.id,
      otherUser: otherUser
        ? { id: otherUser.id, username: otherUser.username, name: otherUser.name, role: otherUser.role }
        : null,
      lastMessage: lastMessage
        ? {
            id: lastMessage.id,
            content: lastMessage.content,
            timestamp: lastMessage.created_at,
            sender: lastMessage.sender,
            isOwn: lastMessage.sender_id === currentUserId,
          }
        : null,
      unreadCount,
      lastMessageAt: conversation.last_message_at,
      createdAt: conversation.created_at,
    };
  }

  /** Get other participant in conversation */
  static getOtherParticipant(conversation: any, currentUserId: any) {
    if (!conversation) return null;
    if (conversation.user1_id === currentUserId) return conversation.user2;
    if (conversation.user2_id === currentUserId) return conversation.user1;
    return null;
  }

  /** Check if conversation exists by ID */
  static async exists(conversationId: any) {
    try {
      const conversation = await (Conversation as any).findByPk(conversationId, { attributes: ["id"] });
      return !!conversation;
    } catch (error: any) {
      (logger as any).error("Error checking conversation existence:", error);
      return false;
    }
  }
}

export default ConversationService;
