import { Op } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import { Conversation, ConversationParticipant, User } from "../models/index.js";
import sequelize from "../config/sequelize.js";
import logger from "../config/logger.js";
import { isAdmin, canMessageRole } from "../utils/messagingShared.js";
import { UnreadCountService } from "./UnreadCountService.js";

/**
 * Conversation Service - Handles conversation management
 * Extracted from the over-complex messaging controller
 */

export interface ConversationParticipant {
  id: string;
  conversation_id: string;
  user_id: string;
  user_type: 'admin' | 'user';
}

export interface ConversationData {
  id: string;
  participants: string[];
  participant1_id?: string;
  participant2_id?: string;
  last_message_at?: Date;
  last_message_id?: string;
  created_at: Date;
  updated_at: Date;
}

export interface ConversationWithDetails extends ConversationData {
  otherParticipant?: any;
  lastMessage?: any;
  unreadCount?: number;
}

export class ConversationService {
  /**
   * Verify if user participates in a conversation (supports legacy schema)
   */
  static async isUserParticipant(conversationId: string, userId: string): Promise<boolean> {
    // Modern schema: ConversationParticipant
    const participant = await ConversationParticipant.findOne({
      where: { conversation_id: conversationId, user_id: userId },
    });
    if (participant) return true;

    // Legacy schema: conversations.participant1_id / participant2_id (best-effort)
    try {
      const conv = await Conversation.findByPk(conversationId, {
        attributes: ["id", "participant1_id", "participant2_id"],
        raw: true,
      });
      if (conv && (conv as any).participant1_id === userId) return true;
      if (conv && (conv as any).participant2_id === userId) return true;
    } catch {
      // ignore, legacy columns may not exist
    }
    return false;
  }

  /**
   * Get conversations that user has access to
   */
  static async getUserConversations(userId: string): Promise<string[]> {
    const participantRows = await ConversationParticipant.findAll({
      where: { user_id: userId },
      attributes: ["conversation_id"],
      raw: true,
    });
    return participantRows.map((p: any) => p.conversation_id);
  }

  /**
   * Find existing conversation between two users
   */
  static async findConversationBetweenUsers(userId1: string, userId2: string): Promise<any | null> {
    const existingParticipants = await ConversationParticipant.findAll({
      where: { user_id: { [Op.in]: [userId1, userId2] } },
      group: ["conversation_id"],
      having: (sequelize as any).literal("COUNT(DISTINCT user_id) = 2"),
    });

    if (existingParticipants.length > 0) {
      return await Conversation.findByPk((existingParticipants as any)[0].conversation_id);
    }

    return null;
  }

  /**
   * Create a new conversation between two users
   */
  static async createConversation(userId1: string, userId2: string, user1Role: string, user2Role: string): Promise<any> {
    const conversationId = uuidv4();

    logger.debug("Creating new conversation", { conversationId, userId1, userId2 });

    // Create conversation with participant columns (for legacy compatibility)
    const conversation = await Conversation.create({
      id: conversationId,
      participant1_id: userId1,
      participant2_id: userId2
    });

    // Create conversation participants
    const user1IsAdmin = ["super_admin", "co_admin"].includes(user1Role);
    const user2IsAdmin = ["super_admin", "co_admin"].includes(user2Role);

    await ConversationParticipant.bulkCreate([
      {
        id: uuidv4(),
        conversation_id: conversation.id,
        user_id: userId1,
        user_type: user1IsAdmin ? "admin" : "user"
      },
      {
        id: uuidv4(),
        conversation_id: conversation.id,
        user_id: userId2,
        user_type: user2IsAdmin ? "admin" : "user"
      },
    ]);

    logger.debug("Created conversation participants", {
      conversationId: conversation.id,
      userId1,
      userId2
    });

    // Initialize unread counters
    try {
      await this.initializeUnreadCounters(conversation.id, userId1, userId2);
    } catch (error) {
      logger.debug("Failed to initialize unread counters (likely table absent):", error);
    }

    return conversation;
  }

  /**
   * Find or create conversation between two users
   */
  static async findOrCreateConversation(
    senderId: string,
    recipientId: string,
    senderRole: string,
    recipientRole: string
  ): Promise<any> {
    // Try to find existing conversation
    const existingConversation = await this.findConversationBetweenUsers(senderId, recipientId);
    if (existingConversation) {
      return existingConversation;
    }

    // Create new conversation
    return await this.createConversation(senderId, recipientId, senderRole, recipientRole);
  }

  /**
   * Get conversation with participant details
   */
  static async getConversationWithParticipants(conversationId: string): Promise<ConversationWithDetails | null> {
    const conversation = await Conversation.findByPk(conversationId);
    if (!conversation) return null;

    const participants = await ConversationParticipant.findAll({
      where: { conversation_id: conversationId },
      include: [
        {
          model: User,
          as: "user",
          attributes: ["id", "username", "name", "role"],
        },
      ],
    });

    const participantUsers = participants.map((p: any) => ({
      id: p.user_id,
      user: (p as any).user,
      userType: p.user_type
    }));

    return {
      ...(conversation as any).dataValues,
      participants: participantUsers.map(p => p.id)
    };
  }

  /**
   * Get the other participant in a conversation
   */
  static async getOtherParticipant(conversationId: string, currentUserId: string): Promise<any | null> {
    const participants = await ConversationParticipant.findAll({
      where: { conversation_id: conversationId },
      include: [
        {
          model: User,
          as: "user",
          attributes: ["id", "username", "name", "role"],
        },
      ],
    });

    const otherParticipant = participants.find((p: any) => p.user_id !== currentUserId);
    return otherParticipant ? (otherParticipant as any).user : null;
  }

  /**
   * Get conversation details for API response
   */
  static async getConversationDetails(
    conversationId: string,
    currentUserId: string,
    includeUnreadCount: boolean = true
  ): Promise<ConversationWithDetails | null> {
    const conversation = await Conversation.findByPk(conversationId);
    if (!conversation) return null;

    const [otherParticipant, unreadCount] = await Promise.all([
      this.getOtherParticipant(conversationId, currentUserId),
      includeUnreadCount
        ? UnreadCountService.getConversationUnreadCounts(currentUserId, [conversationId])
            .then(counts => counts[conversationId] || 0)
        : Promise.resolve(0)
    ]);

    return {
      ...(conversation as any).dataValues,
      otherParticipant,
      unreadCount
    };
  }

  /**
   * Update conversation's last message details
   */
  static async updateLastMessage(
    conversationId: string,
    messageId: string,
    messageTimestamp: Date
  ): Promise<void> {
    await Conversation.update({
      last_message_at: messageTimestamp,
      last_message_id: messageId,
    }, {
      where: { id: conversationId }
    });
  }

  /**
   * Validate if user can send message to recipient based on roles
   */
  static validateMessagingPermission(senderRole: string, recipientRole: string): boolean {
    return canMessageRole(senderRole, recipientRole);
  }

  /**
   * Validate conversation access
   */
  static async validateConversationAccess(conversationId: string, userId: string): Promise<boolean> {
    return await this.isUserParticipant(conversationId, userId);
  }

  /**
   * Get multiple conversations with pagination
   */
  static async getPaginatedConversations(
    userId: string,
    limit: number = 20,
    cursor?: string
  ): Promise<{ conversations: ConversationWithDetails[], nextCursor: string | null }> {
    const accessibleConvIds = await this.getUserConversations(userId);
    if (accessibleConvIds.length === 0) {
      return { conversations: [], nextCursor: null };
    }

    // Build where clause
    const whereClause: any = { id: { [Op.in]: accessibleConvIds } };
    if (cursor) {
      whereClause.last_message_at = { [Op.lt]: new Date(cursor) };
    }

    // Fetch conversations
    const conversations = await Conversation.findAll({
      attributes: ["id", "last_message_at", "updated_at"],
      where: whereClause,
      order: [["last_message_at", "DESC"]],
      limit: Math.min(limit, 50), // Cap at 50
    });

    const conversationIds = conversations.map((c: any) => c.id);
    if (conversationIds.length === 0) {
      return { conversations: [], nextCursor: null };
    }

    // Get participants and unread counts
    const [participants, unreadCounts] = await Promise.all([
      this.getParticipantsForConversations(conversationIds),
      UnreadCountService.getConversationUnreadCounts(userId, conversationIds)
    ]);

    // Format conversations
    const formattedConversations = await Promise.all(
      conversations.map(async (conversation: any) => {
        const otherParticipant = participants[conversation.id];
        const unreadCount = unreadCounts[conversation.id] || 0;

        return {
          ...(conversation as any).dataValues,
          otherParticipant,
          unreadCount
        };
      })
    );

    // Sort by lastMessageAt (most recent first)
    formattedConversations.sort((a: any, b: any) => {
      const aTime = new Date(a.last_message_at || a.updated_at || 0).getTime();
      const bTime = new Date(b.last_message_at || b.updated_at || 0).getTime();
      return bTime - aTime;
    });

    const nextCursor = formattedConversations.length > 0
      ? formattedConversations[formattedConversations.length - 1].last_message_at
      : null;

    return { conversations: formattedConversations, nextCursor };
  }

  /**
   * Get participants for multiple conversations
   */
  private static async getParticipantsForConversations(conversationIds: string[]): Promise<Record<string, any>> {
    const participantRows = await ConversationParticipant.findAll({
      where: { conversation_id: { [Op.in]: conversationIds } },
      include: [
        {
          model: User,
          as: "user",
          attributes: ["id", "username", "name", "role"],
        },
      ],
    });

    const otherUserByConv: Record<string, any> = {};

    // Group by conversation and find "other" user (not the current user)
    // Note: This method doesn't know the current user, so it returns all participants
    // The caller should filter for the "other" participant
    participantRows.forEach((row: any) => {
      if (!otherUserByConv[row.conversation_id]) {
        otherUserByConv[row.conversation_id] = [];
      }
      otherUserByConv[row.conversation_id].push((row as any).user);
    });

    return otherUserByConv;
  }

  /**
   * Initialize unread counters for a new conversation
   */
  private static async initializeUnreadCounters(conversationId: string, userId1: string, userId2: string): Promise<void> {
    // Import here to avoid circular dependency
    const { initializeUnreadCounters } = await import("../utils/unreadCountManager.js");
    await initializeUnreadCounters(conversationId, userId1, userId2);
  }
}