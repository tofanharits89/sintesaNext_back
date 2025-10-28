import { v4 as uuidv4 } from "uuid";
import { MessageRepository } from "../repositories/MessageRepository.js";
import { ConversationService } from "./ConversationService.js";
import logger from "../../../config/logger.js";

interface CreateMessageOptions {
  content: string;
  senderId: string;
  recipientId?: string | null;
  conversationId?: string | null;
  senderRole: string;
  clientTimestamp?: Date;
  tempId?: string;
}

interface MessageResult {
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
  private messageRepository: MessageRepository;
  private conversationService: typeof ConversationService;

  constructor() {
    this.messageRepository = new MessageRepository();
    this.conversationService = ConversationService;
  }

  /**
   * Create a new message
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
    } = options;

    // Validate input
    if (!content?.trim()) {
      throw new Error("Message content cannot be empty");
    }

    if (!recipientId && !conversationId) {
      throw new Error("Either recipientId or conversationId is required");
    }

    let actualConversationId = conversationId;
    let actualRecipientId = recipientId;
    const isNewConversation = !conversationId;

    // Find or create conversation
    if (!conversationId && recipientId) {
      const conversation = await ConversationService.findOrCreateConversation(
        senderId,
        recipientId,
        senderRole
      );
      actualConversationId = (conversation as any).id;
      actualRecipientId = recipientId;
    }

    if (!actualConversationId || !actualRecipientId) {
      throw new Error("Could not determine conversation or recipient");
    }

    // Check for duplicates
    const duplicate = await this.messageRepository.findRecentDuplicates(
      actualConversationId,
      senderId,
      content
    );

    if (duplicate && duplicate.length > 0) {
      const existingId = duplicate[0].id;
      logger.warn("Duplicate message prevented", {
        existingId,
        tempId,
        conversationId: actualConversationId,
      });

      const fullMessage = await this.messageRepository.findById(existingId);
      if (fullMessage) {
        return {
          id: fullMessage.id,
          content: fullMessage.content,
          timestamp: fullMessage.created_at,
          conversationId: actualConversationId,
          sender: (fullMessage as any).sender,
          recipient: null,
          senderType: fullMessage.sender_type,
          tempId,
          sequence: fullMessage.sequence,
          isDuplicate: true,
        };
      }
    }

    // Create message in transaction
    const message = await (sequelize as any).transaction(async (t: any) => {
      const sequence = await this.messageRepository.getNextSequence(
        actualConversationId,
        t
      );

      const newMessage = await this.messageRepository.create(
        {
          id: uuidv4(),
          conversation_id: actualConversationId,
          sender_id: senderId,
          recipient_id: actualRecipientId,
          sender_type:
            senderRole === "super_admin" ||
            senderRole === "co_admin" ||
            senderRole === "admin"
              ? "admin"
              : "user",
          content: content.trim(),
          sequence,
          client_timestamp: clientTimestamp || null,
          read_status: { [senderId]: new Date().toISOString() },
        },
        t
      );

      await this.messageRepository.updateConversationAfterMessage(
        actualConversationId,
        newMessage.id,
        t
      );

      return newMessage;
    });

    logger.info("[MessageService] Created message", {
      id: message.id,
      conversationId: actualConversationId,
      senderId,
      recipientId: actualRecipientId,
    });

    // Get full message
    const fullMessage = await this.messageRepository.findById(message.id);

    return {
      id: fullMessage.id,
      content: fullMessage.content,
      timestamp: fullMessage.created_at,
      conversationId: actualConversationId,
      sender: (fullMessage as any).sender,
      recipient: { id: actualRecipientId },
      senderType: fullMessage.sender_type,
      tempId,
      sequence: fullMessage.sequence,
      isNewConversation,
    };
  }
}

// Import sequelize at the bottom to avoid circular dependencies
import sequelize from "../../../config/sequelize.js";
