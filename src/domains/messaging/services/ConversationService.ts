import { BaseService } from "../../../core/base-classes/BaseService.js";
import { ConversationRepository } from "../repositories/ConversationRepository.js";
import { GetConversationsQuery, PaginationResult } from "../types/index.js";
import { v4 as uuidv4 } from "uuid";
import sequelize from "../../../config/sequelize.js";
import { QueryTypes } from "sequelize";
import { Conversation, ConversationParticipant } from "../../../models/index.js";

export class ConversationService extends BaseService {
  constructor(private repository: ConversationRepository) {
    super(60); // 1 minute cache for real-time data
  }

  /**
   * Find or create a conversation between two users
   */
  static async findOrCreateConversation(
    userId1: string,
    userId2: string,
    senderRole: string
  ): Promise<any> {
    try {
      // Check if conversation already exists between these two users
      const [existingConversation] = await sequelize.query(
        `
        SELECT c.id
        FROM conversations c
        INNER JOIN conversation_participants cp1 ON c.id = cp1.conversation_id AND cp1.user_id = :userId1
        INNER JOIN conversation_participants cp2 ON c.id = cp2.conversation_id AND cp2.user_id = :userId2
        WHERE c.conversation_type = 'direct'
        LIMIT 1
        `,
        {
          replacements: { userId1, userId2 },
          type: QueryTypes.SELECT,
        },
      ) as any[];

      if (existingConversation && existingConversation.length > 0) {
        return await (Conversation as any).findByPk(existingConversation[0].id);
      }

      // Create new conversation
      const newConversation = await (Conversation as any).create({
        id: uuidv4(),
        conversation_type: 'direct',
        created_at: new Date(),
        updated_at: new Date(),
      });

      // Add both users as participants
      await (ConversationParticipant as any).bulkCreate([
        {
          conversation_id: newConversation.id,
          user_id: userId1,
          joined_at: new Date(),
        },
        {
          conversation_id: newConversation.id,
          user_id: userId2,
          joined_at: new Date(),
        },
      ]);

      return newConversation;
    } catch (error) {
      console.error("Error in findOrCreateConversation:", error);
      throw error;
    }
  }

  async getConversations(userId: string, query: GetConversationsQuery): Promise<PaginationResult> {
    try {
      this.logger.debug(`Getting conversations for user ${userId}`);
      
      // Get user's accessible conversations
      const participantRows = await this.repository.getUserConversations(userId);
      const conversationIds = participantRows.map(p => p.conversation_id);
      
      if (conversationIds.length === 0) {
        return { conversations: [], nextCursor: null };
      }

      // Fetch conversations with pagination
      const conversations = await this.repository.getConversationsWithPagination(
        conversationIds,
        query.limit || 20,
        query.cursor
      );

      if (conversations.length === 0) {
        return { conversations: [], nextCursor: null };
      }

      // Get other participants
      const otherParticipants = await this.repository.getOtherParticipants(
        conversations.map(c => c.id),
        userId
      );

      // Get last messages
      const lastMessages = await this.repository.getLastMessages(
        conversations.map(c => c.id)
      );

      // Get unread counts
      const unreadCounts = await this.repository.getUnreadCounts(
        conversations.map(c => c.id),
        userId
      );

      // Format response
      const formattedConversations = conversations.map(conv => ({
        id: conv.id,
        lastMessageAt: conv.last_message_at,
        updatedAt: conv.updated_at,
        otherParticipant: otherParticipants[conv.id] || null,
        lastMessage: lastMessages[conv.id] || null,
        unreadCount: unreadCounts[conv.id] || 0,
      }));

      // Sort by last message time
      formattedConversations.sort((a, b) => 
        new Date(b.lastMessageAt || b.updatedAt || 0).getTime() - 
        new Date(a.lastMessageAt || a.updatedAt || 0).getTime()
      );

      const nextCursor = formattedConversations.length > 0 
        ? formattedConversations[formattedConversations.length - 1].lastMessageAt 
        : null;

      return { conversations: formattedConversations, nextCursor };
    } catch (error) {
      this.handleError(error, 'getConversations');
    }
  }

  async getUnreadCount(userId: string): Promise<{ total: number; byConversation: Record<string, number> }> {
    try {
      const cacheKey = this.getCacheKey('unread_count', userId);
      
      return this.getOrCache(cacheKey, async () => {
        const participantRows = await this.repository.getUserConversations(userId);
        const conversationIds = participantRows.map(p => p.conversation_id);
        
        if (conversationIds.length === 0) {
          return { total: 0, byConversation: {} };
        }

        const unreadCounts = await this.repository.getUnreadCounts(conversationIds, userId);
        const total = Object.values(unreadCounts).reduce((sum, count) => sum + count, 0);

        return { total, byConversation: unreadCounts };
      }, 30); // Cache for 30 seconds
    } catch (error) {
      this.handleError(error, 'getUnreadCount');
    }
  }
}