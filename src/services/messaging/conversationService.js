import { Op } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import sequelize from "../../config/sequelize.js";
import { Conversation, User, Message } from "../../models/index.js";
import logger from "../../config/logger.js";
import { isAdmin } from "../../utils/messagingShared.js";
import ErrorHandlingService from "./errorHandlingService.js";

/**
 * ConversationService - Handles conversation management and participant validation
 * Extracted from MessagingHandler for better separation of concerns
 */
export class ConversationService {
  constructor() {
    this.errorHandler = new ErrorHandlingService();
  }

  /**
   * Find or create a conversation between two users
   * @param {string} senderId - Sender user ID
   * @param {string} recipientId - Recipient user ID
   * @param {string} senderRole - Sender role
   * @returns {Promise<Object>} Conversation object
   */
  static async findOrCreateConversation(senderId, recipientId, senderRole) {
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
    } catch (error) {
      logger.error('Error finding or creating conversation:', error);
      throw new Error('Failed to find or create conversation');
    }
  }

  /**
   * Find existing conversation between two users
   * @param {string} senderId - Sender user ID
   * @param {string} recipientId - Recipient user ID
   * @returns {Promise<Object|null>} Conversation if found
   */
  static async findExistingConversation(senderId, recipientId) {
    try {
      // Check both directions for existing conversation
      const conversation = await Conversation.findOne({
        where: {
          [Op.or]: [
            {
              [Op.and]: [
                { user1_id: senderId },
                { user2_id: recipientId }
              ]
            },
            {
              [Op.and]: [
                { user1_id: recipientId },
                { user2_id: senderId }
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
      });

      return conversation;
    } catch (error) {
      logger.error('Error finding existing conversation:', error);
      return null;
    }
  }

  /**
   * Create a new conversation between two users
   * @param {string} senderId - Sender user ID
   * @param {string} recipientId - Recipient user ID
   * @param {string} senderRole - Sender role
   * @returns {Promise<Object>} Created conversation
   */
  static async createNewConversation(senderId, recipientId, senderRole) {
    try {
      // Determine user order (admin first for consistency)
      let user1Id, user2Id;
      if (isAdmin(senderRole)) {
        user1Id = senderId;
        user2Id = recipientId;
      } else {
        // Check if recipient is admin
        const recipient = await User.findByPk(recipientId, {
          attributes: ['role']
        });
        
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
        user1_id: user1Id,
        user2_id: user2Id,
        last_message_at: new Date(),
        unread_count_user1: 0,
        unread_count_user2: 0,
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
      });

      return fullConversation;
    } catch (error) {
      logger.error('Error creating new conversation:', error);
      throw new Error('Failed to create conversation');
    }
  }

  /**
   * Validate if user can participate in conversation
   * @param {string} conversationId - Conversation ID
   * @param {string} userId - User ID to validate
   * @returns {Promise<boolean>} True if user can participate
   */
  static async validateParticipant(conversationId, userId) {
    try {
      const conversation = await Conversation.findOne({
        where: {
          id: conversationId,
          [Op.or]: [
            { user1_id: userId },
            { user2_id: userId }
          ]
        }
      });

      return !!conversation;
    } catch (error) {
      logger.error('Error validating participant:', error);
      return false;
    }
  }

  /**
   * Get conversation participants
   * @param {string} conversationId - Conversation ID
   * @returns {Promise<Array>} Array of participant user objects
   */
  static async getParticipants(conversationId) {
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
      });

      if (!conversation) {
        return [];
      }

      return [conversation.user1, conversation.user2].filter(Boolean);
    } catch (error) {
      logger.error('Error getting conversation participants:', error);
      return [];
    }
  }

  /**
   * Update conversation denormalized fields after message
   * @param {string} conversationId - Conversation ID
   * @param {string} senderId - Sender user ID
   * @param {string} content - Message content
   * @returns {Promise<void>}
   */
  static async updateAfterMessage(conversationId, senderId, content) {
    try {
      const conversation = await Conversation.findByPk(conversationId);
      if (!conversation) {
        throw new Error('Conversation not found');
      }

      // Determine which user gets unread count increment
      const isUser1Sender = conversation.user1_id === senderId;
      const updateData = {
        last_message_at: new Date(),
        last_message_content: content.substring(0, 255), // Truncate for preview
      };

      // Increment unread count for recipient
      if (isUser1Sender) {
        updateData.unread_count_user2 = sequelize.literal('unread_count_user2 + 1');
      } else {
        updateData.unread_count_user1 = sequelize.literal('unread_count_user1 + 1');
      }

      await conversation.update(updateData);

      logger.debug('Conversation updated after message', { 
        conversationId,
        senderId,
        isUser1Sender 
      });
    } catch (error) {
      logger.error('Error updating conversation after message:', error);
      throw new Error('Failed to update conversation');
    }
  }

  /**
   * Decrement unread count for user
   * @param {string} conversationId - Conversation ID
   * @param {string} userId - User ID
   * @param {number} [count=1] - Count to decrement
   * @returns {Promise<void>}
   */
  static async decrementUnreadCount(conversationId, userId, count = 1) {
    try {
      const conversation = await Conversation.findByPk(conversationId);
      if (!conversation) {
        return;
      }

      const isUser1 = conversation.user1_id === userId;
      const updateData = {};

      if (isUser1) {
        updateData.unread_count_user1 = Math.max(0, conversation.unread_count_user1 - count);
      } else {
        updateData.unread_count_user2 = Math.max(0, conversation.unread_count_user2 - count);
      }

      await conversation.update(updateData);

      logger.debug('Unread count decremented', { 
        conversationId,
        userId,
        count,
        isUser1 
      });
    } catch (error) {
      logger.error('Error decrementing unread count:', error);
    }
  }

  /**
   * Get conversations list for a user with pagination
   * @param {string} userId - User ID
   * @param {number} [page=1] - Page number
   * @param {number} [limit=20] - Items per page
   * @returns {Promise<Object>} Conversations list with metadata
   */
  static async getConversationsList(userId, page = 1, limit = 20) {
    try {
      const offset = (page - 1) * limit;

      const { count, rows: conversations } = await Conversation.findAndCountAll({
        where: {
          [Op.or]: [
            { user1_id: userId },
            { user2_id: userId }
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
        conversations.map(async (conv) => {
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
          });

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
    } catch (error) {
      logger.error('Error getting conversations list:', error);
      throw new Error('Failed to get conversations list');
    }
  }

  /**
   * Format conversation for list display
   * @param {Object} conversation - Conversation object
   * @param {Object} lastMessage - Last message object
   * @param {string} currentUserId - Current user ID
   * @returns {Object} Formatted conversation
   */
  static formatConversationForList(conversation, lastMessage, currentUserId) {
    const isUser1 = conversation.user1_id === currentUserId;
    const otherUser = isUser1 ? conversation.user2 : conversation.user1;
    const unreadCount = isUser1 ? conversation.unread_count_user1 : conversation.unread_count_user2;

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
   * @param {Object} conversation - Conversation object
   * @param {string} currentUserId - Current user ID
   * @returns {Object|null} Other user object
   */
  static getOtherParticipant(conversation, currentUserId) {
    if (!conversation) return null;
    
    if (conversation.user1_id === currentUserId) {
      return conversation.user2;
    } else if (conversation.user2_id === currentUserId) {
      return conversation.user1;
    }
    
    return null;
  }

  /**
   * Check if conversation exists by ID
   * @param {string} conversationId - Conversation ID
   * @returns {Promise<boolean>} True if conversation exists
   */
  static async exists(conversationId) {
    try {
      const conversation = await Conversation.findByPk(conversationId, {
        attributes: ['id']
      });
      return !!conversation;
    } catch (error) {
      logger.error('Error checking conversation existence:', error);
      return false;
    }
  }
}

export default ConversationService;