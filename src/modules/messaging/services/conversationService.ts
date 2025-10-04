/**
 * ConversationService - Handles conversation management and participant validation
 * Extracted from MessagingHandler for better separation of concerns
 */

import { Op } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import sequelize from '../../../config/sequelize.js';
import { Conversation, User, Message } from '../../../models/index.js';
import logger from '../../../config/logger.js';
import { isAdmin } from '../../../utils/messagingShared.js';
import ErrorHandlingService from './errorHandlingService.js';

/**
 * User interface for conversation participants
 */
interface ConversationUser {
  id: string;
  username: string;
  name: string;
  role: string;
}

/**
 * Conversation with user details interface
 */
interface ConversationWithUsers {
  id: string;
  participant1_id: string;
  participant2_id: string;
  last_message_at: Date | null;
  created_at?: Date;
  updated_at?: Date;
  user1?: ConversationUser;
  user2?: ConversationUser;
}

/**
 * Last message interface
 */
interface LastMessage {
  id: string;
  content: string;
  created_at: Date;
  sender_id: string;
  sender: ConversationUser;
}

/**
 * Formatted conversation for list display
 */
interface FormattedConversation {
  id: string;
  otherUser: ConversationUser;
  lastMessage: {
    id: string;
    content: string;
    timestamp: Date;
    sender: ConversationUser;
    isOwn: boolean;
  } | null;
  unreadCount: number;
  lastMessageAt: Date;
  createdAt: Date;
}

/**
 * Pagination metadata interface
 */
interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

/**
 * Conversations list response interface
 */
interface ConversationsListResponse {
  conversations: FormattedConversation[];
  pagination: PaginationMeta;
}

/**
 * ConversationService - Handles conversation management and participant validation
 */
export class ConversationService {
  private errorHandler: ErrorHandlingService;

  constructor() {
    this.errorHandler = new ErrorHandlingService();
  }

  /**
   * Find or create a conversation between two users
   */
  static async findOrCreateConversation(
    senderId: string, 
    recipientId: string, 
    senderRole: string
  ): Promise<ConversationWithUsers> {
    try {
      // Try to find existing conversation
      let conversation = await this.findExistingConversation(senderId, recipientId);
      
      if (conversation) {
        logger.debug('Found existing conversation', { 
          conversationId: conversation.id,
          senderId,
          recipientId 
        });
        return conversation;
      }

      // Create new conversation
      conversation = await this.createNewConversation(senderId, recipientId, senderRole);
      
      logger.debug('Created new conversation', { 
        conversationId: conversation.id,
        senderId,
        recipientId 
      });
      
      return conversation;
    } catch (error: any) {
      logger.error('Error finding or creating conversation:', error);
      throw new Error('Failed to find or create conversation');
    }
  }

  /**
   * Find existing conversation between two users
   */
  static async findExistingConversation(
    senderId: string, 
    recipientId: string
  ): Promise<ConversationWithUsers | null> {
    try {
      // Check both directions for existing conversation
      const conversation = await Conversation.findOne({
        where: {
          [Op.or]: [
            {
              [Op.and]: [
                { participant1_id: senderId },
                { participant2_id: recipientId }
              ]
            },
            {
              [Op.and]: [
                { participant1_id: recipientId },
                { participant2_id: senderId }
              ]
            }
          ]
        },
        include: [
          {
            model: User,
            as: "user1",
            attributes: ["id", "username", "name", "role"],
          },
          {
            model: User,
            as: "user2",
            attributes: ["id", "username", "name", "role"],
          },
        ],
      }) as unknown as ConversationWithUsers | null;

      return conversation;
    } catch (error: any) {
      logger.error('Error finding existing conversation:', error);
      return null;
    }
  }

  /**
   * Create a new conversation between two users
   */
  static async createNewConversation(
    senderId: string, 
    recipientId: string, 
    senderRole: string
  ): Promise<ConversationWithUsers> {
    try {
      // Validate required IDs
      if (!senderId || !recipientId) {
        throw new Error('Both senderId and recipientId are required');
      }

      // Determine user order (admin first for consistency)
      let user1Id: string, user2Id: string;
      if (isAdmin(senderRole)) {
        user1Id = senderId;
        user2Id = recipientId;
      } else {
        // Check if recipient is admin
        const recipient = await User.findByPk(recipientId, {
          attributes: ['role']
        }) as { role: string } | null;
        
        if (recipient && isAdmin(recipient.role)) {
          user1Id = recipientId;
          user2Id = senderId;
        } else {
          user1Id = senderId;
          user2Id = recipientId;
        }
      }

      const conversation = await Conversation.create({
        id: uuidv4(),
        participant1_id: user1Id,
        participant2_id: user2Id,
        last_message_at: new Date(),
      });

      // Load conversation with user details
      const fullConversation = await Conversation.findByPk(conversation.id, {
        include: [
          {
            model: User,
            as: "user1",
            attributes: ["id", "username", "name", "role"],
          },
          {
            model: User,
            as: "user2",
            attributes: ["id", "username", "name", "role"],
          },
        ],
      }) as unknown as ConversationWithUsers;

      return fullConversation;
    } catch (error: any) {
      logger.error('Error creating new conversation:', error);
      throw new Error('Failed to create conversation');
    }
  }

  /**
   * Validate if user can participate in conversation
   */
  static async validateParticipant(conversationId: string, userId: string): Promise<boolean> {
    try {
      const conversation = await Conversation.findOne({
        where: {
          id: conversationId,
          [Op.or]: [
            { participant1_id: userId },
            { participant2_id: userId }
          ]
        }
      });

      return !!conversation;
    } catch (error: any) {
      logger.error('Error validating participant:', error);
      return false;
    }
  }

  /**
   * Get conversation participants
   */
  static async getParticipants(conversationId: string): Promise<ConversationUser[]> {
    try {
      const conversation = await Conversation.findByPk(conversationId, {
        include: [
          {
            model: User,
            as: "user1",
            attributes: ["id", "username", "name", "role"],
          },
          {
            model: User,
            as: "user2",
            attributes: ["id", "username", "name", "role"],
          },
        ],
      }) as ConversationWithUsers | null;

      if (!conversation) {
        return [];
      }

      return [conversation.user1, conversation.user2].filter((u): u is ConversationUser => !!u);
    } catch (error: any) {
      logger.error('Error getting conversation participants:', error);
      return [];
    }
  }

  /**
   * Update conversation denormalized fields after message
   */
  static async updateAfterMessage(
    conversationId: string, 
    senderId: string, 
    content: string
  ): Promise<void> {
    try {
      const conversation = await Conversation.findByPk(conversationId);
      if (!conversation) {
        throw new Error('Conversation not found');
      }

      // Determine which user gets unread count increment
      const isUser1Sender = (conversation as any).participant1_id === senderId;
      const updateData: any = {
        last_message_at: new Date(),
      };

      // Note: unread counters are maintained in unread_counters table (see migration 009)
      // We no longer update non-existent denormalized columns here.

      await conversation.update(updateData);

      logger.debug('Conversation updated after message', { 
        conversationId,
        senderId,
        isUser1Sender 
      });
    } catch (error: any) {
      logger.error('Error updating conversation after message:', error);
      throw new Error('Failed to update conversation');
    }
  }

  /**
   * Decrement unread count for user
   */
  static async decrementUnreadCount(
    conversationId: string, 
    userId: string, 
    count: number = 1
  ): Promise<void> {
    try {
      const conversation = await Conversation.findByPk(conversationId);
      if (!conversation) {
        return;
      }

      // Note: unread counters are maintained in unread_counters table; no updates on conversations

      logger.debug('Unread count decremented', { 
        conversationId,
        userId,
        count,
      });
    } catch (error: any) {
      logger.error('Error decrementing unread count:', error);
    }
  }

  /**
   * Get conversations list for a user with pagination
   */
  static async getConversationsList(
    userId: string, 
    page: number = 1, 
    limit: number = 20
  ): Promise<ConversationsListResponse> {
    try {
      const offset = (page - 1) * limit;

      const { count, rows: conversations } = await Conversation.findAndCountAll({
        where: {
          [Op.or]: [
            { participant1_id: userId },
            { participant2_id: userId }
          ]
        },
        include: [
          {
            model: User,
            as: "user1",
            attributes: ["id", "username", "name", "role"],
          },
          {
            model: User,
            as: "user2",
            attributes: ["id", "username", "name", "role"],
          },
        ],
        order: [['last_message_at', 'DESC']],
        limit,
        offset,
      });

      // Get last message for each conversation
      const conversationsWithMessages = await Promise.all(
        conversations.map(async (conv: any) => {
          const lastMessage = await Message.findOne({
            where: { conversation_id: conv.id },
            include: [
              {
                model: User,
                as: "sender",
                attributes: ["id", "username", "name", "role"],
              },
            ],
            order: [['sequence', 'DESC']],
          }) as unknown as LastMessage | null;

          return this.formatConversationForList(conv, lastMessage, userId);
        })
      );

      return {
        conversations: conversationsWithMessages,
        pagination: {
          page,
          limit,
          total: count,
          totalPages: Math.ceil(count / limit),
          hasNext: page < Math.ceil(count / limit),
          hasPrev: page > 1
        }
      };
    } catch (error: any) {
      logger.error('Error getting conversations list:', error);
      throw new Error('Failed to get conversations list');
    }
  }

  /**
   * Format conversation for list display
   */
  static formatConversationForList(
    conversation: any, 
    lastMessage: LastMessage | null, 
    currentUserId: string
  ): FormattedConversation {
    const isUser1 = conversation.participant1_id === currentUserId;
    const otherUser = isUser1 ? conversation.user2 : conversation.user1;
    const unreadCount = 0; // Unread counters are tracked in unread_counters table

    return {
      id: conversation.id,
      otherUser: {
        id: otherUser.id,
        username: otherUser.username,
        name: otherUser.name,
        role: otherUser.role,
      },
      lastMessage: lastMessage ? {
        id: lastMessage.id,
        content: lastMessage.content,
        timestamp: lastMessage.created_at,
        sender: lastMessage.sender,
        isOwn: lastMessage.sender_id === currentUserId,
      } : null,
      unreadCount,
      lastMessageAt: conversation.last_message_at,
      createdAt: conversation.created_at,
    };
  }

  /**
   * Get other participant in conversation
   */
  static getOtherParticipant(
    conversation: ConversationWithUsers | null, 
    currentUserId: string
  ): ConversationUser | null {
    if (!conversation) return null;
    
    if (conversation.participant1_id === currentUserId) {
      return conversation.user2 ?? null;
    } else if (conversation.participant2_id === currentUserId) {
      return conversation.user1 ?? null;
    }
    
    return null;
  }

  /**
   * Check if conversation exists by ID
   */
  static async exists(conversationId: string): Promise<boolean> {
    try {
      const conversation = await Conversation.findByPk(conversationId, {
        attributes: ['id']
      });
      return !!conversation;
    } catch (error: any) {
      logger.error('Error checking conversation existence:', error);
      return false;
    }
  }
}

export default ConversationService;