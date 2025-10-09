import crypto from "crypto";
import { v4 as uuidv4 } from "uuid";
import { Op } from "sequelize";
import { Message, User } from "../models/index.js";
import sequelize from "../config/sequelize.js";
import logger from "../config/logger.js";
import { ConversationService } from "./ConversationService.js";
import { UnreadCountService } from "./UnreadCountService.js";
import { isAdmin } from "../utils/messagingShared.js";
import { rateLimiter } from "./rateLimitService.js";

/**
 * Message Service - Handles message creation, validation, and management
 * Extracted from the over-complex messaging controller
 */

export interface MessageData {
  id: string;
  conversation_id: string;
  sender_id: string;
  recipient_id: string;
  content: string;
  sender_type: 'admin' | 'user';
  sequence: number;
  message_hash?: string;
  client_timestamp?: Date;
  read_status?: Record<string, string>;
  created_at: Date;
  updated_at: Date;
}

export interface SendMessageRequest {
  recipientId?: string;
  content: string;
  conversationId?: string;
  clientTimestamp?: string | number;
  messageHash?: string;
  tempId?: string;
}

export interface MessageWithSender extends MessageData {
  sender?: any;
  tempId?: string;
  conversationId?: string;
  isDuplicate?: boolean;
}

export interface RateLimitStatus {
  allowed: boolean;
  resetTime?: number;
  current?: number;
  limit?: number;
}

export class MessageService {
  /**
   * Generate message hash for deduplication
   */
  static generateMessageHash(
    content: string,
    senderId: string,
    clientTimestamp?: string | number | null
  ): string {
    const data = `${content}:${senderId}:${clientTimestamp || Date.now()}`;
    return crypto.createHash("sha256").update(data).digest("hex").substring(0, 32);
  }

  /**
   * Send a new message with comprehensive validation
   */
  static async sendMessage(
    senderId: string,
    senderRole: string,
    messageData: SendMessageRequest
  ): Promise<MessageWithSender> {
    const {
      recipientId: rawRecipientId,
      content: rawContent,
      conversationId: rawConversationId,
      clientTimestamp,
      messageHash,
      tempId,
    } = messageData;

    // Validate user session
    if (!senderId) {
      throw new Error("Invalid user session");
    }

    // Rate limiting checks
    await this.checkRateLimits(senderId);

    // Sanitize and validate inputs
    const { content, recipientId, conversationId } = this.validateMessageInputs(
      rawContent,
      rawRecipientId || null,
      rawConversationId || null,
      senderId
    );

    // Check for duplicate message
    const finalMessageHash = messageHash || this.generateMessageHash(content, senderId, clientTimestamp);
    const existingMessage = await this.checkDuplicateMessage(finalMessageHash);
    if (existingMessage) {
      return {
        ...existingMessage,
        tempId,
        isDuplicate: true
      };
    }

    // Get or create conversation
    const conversation = await this.resolveConversation(
      conversationId,
      senderId,
      recipientId,
      senderRole
    );

    // Determine recipient
    const actualRecipientId = await this.determineRecipient(
      conversationId,
      senderId,
      recipientId
    );

    // Create message
    const message = await this.createMessage({
      conversationId: conversation.id,
      senderId,
      recipientId: actualRecipientId,
      content,
      senderRole,
      messageHash: finalMessageHash,
      clientTimestamp
    });

    // Update conversation
    await ConversationService.updateLastMessage(
      conversation.id,
      message.id,
      message.created_at
    );

    // Update unread count
    await UnreadCountService.incrementUnreadCount(conversation.id, actualRecipientId, 1);

    // Load message with sender info
    const fullMessage = await this.loadMessageWithSender(message.id);

    return {
      ...fullMessage,
      tempId,
      conversationId: conversation.id
    };
  }

  /**
   * Get messages for a conversation with pagination
   */
  static async getMessages(
    conversationId: string,
    userId: string,
    page: number = 1,
    limit: number = 20,
    before?: string
  ): Promise<{ messages: any[], pagination: any }> {
    // Validate access
    const hasAccess = await ConversationService.validateConversationAccess(conversationId, userId);
    if (!hasAccess) {
      throw new Error("Access denied to this conversation");
    }

    const offset = (page - 1) * limit;
    const whereClause: any = { conversation_id: conversationId };
    if (before) {
      whereClause.created_at = { [Op.lt]: new Date(before) };
    }

    const messages = await Message.findAndCountAll({
      where: whereClause,
      order: [["created_at", "DESC"]],
      limit,
      offset,
    });

    // Add default sender info (can be enhanced later)
    const formattedMessages = (messages.rows as any[]).map((message: any) => {
      const isSender = message.sender_id === userId;
      const otherUserId = isSender ? message.recipient_id : message.sender_id;
      const readCheckUserId = isSender ? otherUserId : userId;
      const deliveredCheckUserId = isSender ? otherUserId : userId;

      const readStatus = (message.read_status || {}) as Record<string, string | null | undefined>;
      const deliveredStatus = (message.delivered_status || {}) as Record<string, string | null | undefined>;

      return {
        id: message.id,
        content: message.content,
        timestamp: message.timestamp || message.created_at,
        sender: this.getDefaultSenderInfo(message.sender_id),
        senderType: message.sender_type,
        isRead: !!readStatus[readCheckUserId],
        readAt: readStatus[readCheckUserId] || null,
        isDelivered: !!deliveredStatus[deliveredCheckUserId],
        deliveredAt: deliveredStatus[deliveredCheckUserId] || null,
      };
    });

    return {
      messages: formattedMessages,
      pagination: {
        page,
        limit,
        total: messages.count,
        hasMore: offset + limit < messages.count,
        nextBefore: formattedMessages.length > 0 ? formattedMessages[formattedMessages.length - 1].timestamp : null,
      },
    };
  }

  /**
   * Mark messages as read
   */
  static async markAsRead(
    conversationId: string,
    userId: string,
    messageIds: string[]
  ): Promise<{ updatedCount: number; newlyReadCount: number; messageIds: string[] }> {
    // Validate access
    const hasAccess = await ConversationService.validateConversationAccess(conversationId, userId);
    if (!hasAccess) {
      throw new Error("Access denied to this conversation");
    }

    const messages = await Message.findAll({
      where: { id: { [Op.in]: messageIds }, conversation_id: conversationId },
    });

    const idsToNotify: string[] = [];
    let newlyReadCount = 0;

    for (const message of messages as any[]) {
      const readStatus = this.parseStatusField((message as any).read_status);
      const wasRead = !!readStatus[userId];
      const isRecipient = (message as any).recipient_id === userId;

      if (!wasRead && isRecipient) {
        newlyReadCount += 1;
      }

      if (!wasRead) {
        idsToNotify.push((message as any).id);
      }

      readStatus[userId] = new Date().toISOString();
      await (message as any).update({ read_status: readStatus });
    }

    if (newlyReadCount > 0) {
      await UnreadCountService.decrementUnreadCount(conversationId, userId, newlyReadCount);
    }

    return {
      updatedCount: messages.length,
      newlyReadCount,
      messageIds: idsToNotify
    };
  }

  /**
   * Check rate limits for message sending
   */
  private static async checkRateLimits(senderId: string): Promise<void> {
    // Block check
    const blockStatus = await rateLimiter.isBlocked(senderId);
    if (blockStatus.blocked) {
      throw new Error(`User blocked: ${blockStatus.reason}`);
    }

    // Rate limit check
    const rateLimit = await rateLimiter.checkMessageRateLimit(senderId);
    if (!rateLimit.allowed) {
      throw new Error(`Rate limit exceeded. Reset time: ${rateLimit.resetTime}`);
    }
  }

  /**
   * Validate and sanitize message inputs
   */
  private static validateMessageInputs(
    content: string,
    recipientId: string | null,
    conversationId: string | null,
    senderId: string
  ): { content: string; recipientId: string | null; conversationId: string | null } {
    if (!content || content.trim().length === 0) {
      throw new Error("Message content is required");
    }

    if (!recipientId && !conversationId) {
      throw new Error("Either recipientId or conversationId is required");
    }

    if (recipientId && (typeof recipientId !== 'string' || recipientId.trim() === '')) {
      throw new Error("Invalid recipient ID");
    }

    // Validate UUID format
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(senderId)) {
      throw new Error("Invalid user ID format");
    }
    if (recipientId && !uuidRegex.test(recipientId)) {
      throw new Error("Invalid recipient ID format");
    }

    return {
      content: content.trim(),
      recipientId,
      conversationId
    };
  }

  /**
   * Check for duplicate message
   */
  private static async checkDuplicateMessage(messageHash: string): Promise<MessageWithSender | null> {
    if (!messageHash) return null;

    const existingMessage = await Message.findOne({ where: { message_hash: messageHash } });
    if (!existingMessage) return null;

    return await this.loadMessageWithSender(existingMessage.id);
  }

  /**
   * Resolve conversation (find existing or create new)
   */
  private static async resolveConversation(
    conversationId: string | null,
    senderId: string,
    recipientId: string | null,
    senderRole: string
  ) {
    if (conversationId) {
      // Use existing conversation
      const conversation = await ConversationService.getConversationWithParticipants(conversationId);
      if (!conversation) {
        throw new Error("Conversation not found");
      }

      const hasAccess = await ConversationService.validateConversationAccess(conversationId, senderId);
      if (!hasAccess) {
        throw new Error("Access denied to this conversation");
      }

      return conversation as any;
    } else {
      // Create new conversation
      if (!recipientId) {
        throw new Error("Recipient ID is required for new conversation");
      }

      const recipient = await User.findByPk(recipientId);
      if (!recipient) {
        throw new Error("Recipient not found");
      }

      const hasPermission = ConversationService.validateMessagingPermission(senderRole, (recipient as any).role);
      if (!hasPermission) {
        throw new Error("You can only send messages to admin users");
      }

      return await ConversationService.findOrCreateConversation(
        senderId,
        recipientId,
        senderRole,
        (recipient as any).role
      );
    }
  }

  /**
   * Determine actual recipient for message
   */
  private static async determineRecipient(
    conversationId: string | null,
    senderId: string,
    recipientId: string | null
  ): Promise<string> {
    if (recipientId) {
      return recipientId;
    }

    if (conversationId) {
      const participants = await ConversationService.getConversationWithParticipants(conversationId);
      const otherParticipant = participants?.participants?.find((p: string) => p !== senderId);

      if (!otherParticipant) {
        throw new Error("Could not determine recipient");
      }

      return otherParticipant;
    }

    throw new Error("Could not determine recipient");
  }

  /**
   * Create message with sequence generation
   */
  private static async createMessage(data: {
    conversationId: string;
    senderId: string;
    recipientId: string;
    content: string;
    senderRole: string;
    messageHash?: string;
    clientTimestamp?: string | number;
  }): Promise<any> {
    logger.debug("Starting message creation transaction", {
      conversationId: data.conversationId,
      senderId: data.senderId,
      content: data.content.substring(0, 20)
    });

    return await sequelize.transaction(async (t: any) => {
      // Generate sequence number
      const [results] = await sequelize.query(
        `SELECT COALESCE(MAX(sequence), 0) + 1 as next_sequence
         FROM messages
         WHERE conversation_id = :conversationId`,
        {
          replacements: { conversationId: data.conversationId },
          transaction: t,
          type: (sequelize as any).QueryTypes.SELECT,
        },
      );
      const sequence = (results as any).next_sequence;

      // Create message
      const message = await Message.create({
        id: uuidv4(),
        conversation_id: data.conversationId,
        sender_id: data.senderId,
        recipient_id: data.recipientId,
        sender_type: isAdmin(data.senderRole) ? "admin" : "user",
        content: data.content,
        timestamp: new Date(),
        sequence,
        message_hash: data.messageHash,
        client_timestamp: data.clientTimestamp ? new Date(data.clientTimestamp) : null,
        read_status: { [data.senderId]: new Date().toISOString() },
      }, { transaction: t });

      logger.debug("Message created successfully", {
        messageId: message.id,
        content: data.content.substring(0, 20)
      });

      return message;
    });
  }

  /**
   * Load message with sender information
   */
  private static async loadMessageWithSender(messageId: string): Promise<MessageWithSender> {
    const fullMessage = await Message.findByPk(messageId, {
      include: [
        { model: User, as: "sender", attributes: ["id", "username", "name", "role"] }
      ],
    });

    return {
      ...(fullMessage as any).dataValues,
      sender: (fullMessage as any).sender
    };
  }

  /**
   * Get default sender info (can be enhanced to load from database)
   */
  private static getDefaultSenderInfo(senderId: string): any {
    return {
      id: senderId,
      username: "User",
      name: "User",
      role: "user"
    };
  }

  /**
   * Parse status field (read_status, delivered_status, etc.)
   */
  private static parseStatusField(statusField: any): Record<string, string | null> {
    try {
      return typeof statusField === 'object' ? statusField : {};
    } catch {
      return {};
    }
  }
}