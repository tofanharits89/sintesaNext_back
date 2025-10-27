// Message Service - Orchestrates message handlers

import { MessageCreationHandler, type MessageData, type MessageCreationResult } from './creationHandler.js';
import { MessageDeliveryHandler, type MessageDeliveryResult } from './deliveryHandler.js';
import { MessageReadHandler, type MessageReadResult } from './readHandler.js';

export { MessageCreationHandler, type MessageData, type MessageCreationResult };
export { MessageDeliveryHandler, type MessageDeliveryResult };
export { MessageReadHandler, type MessageReadResult };

// Simplified MessageService that orchestrates the handlers
export class MessageService {
  private creationHandler: MessageCreationHandler;
  private deliveryHandler: MessageDeliveryHandler;
  private readHandler: MessageReadHandler;

  constructor() {
    this.creationHandler = new MessageCreationHandler();
    this.deliveryHandler = new MessageDeliveryHandler();
    this.readHandler = new MessageReadHandler();
  }

  // Delegate to creation handler
  async createMessage(messageData: MessageData) {
    return await this.creationHandler.createMessage(messageData);
  }

  // Delegate to delivery handler
  async markMessagesAsDelivered(messageIds: string[], userId: string) {
    return await this.deliveryHandler.markMessagesAsDelivered(messageIds, userId);
  }

  // Delegate to read handler
  async markMessagesAsRead(messageIds: string[], conversationId: string, userId: string) {
    return await this.readHandler.markMessagesAsRead(messageIds, conversationId, userId);
  }

  // Delegate to read handler for unread IDs
  async getUnreadMessageIds(conversationId: string, userId: string) {
    return await this.readHandler.getUnreadMessageIds(conversationId, userId);
  }

  // Static methods for backward compatibility
  static async markAsDelivered(conversationId: string, userId: string) {
    return await MessageDeliveryHandler.markAsDelivered(conversationId, userId);
  }

  static async markAsRead(conversationId: string, userId: string) {
    return await MessageReadHandler.markAsRead(conversationId, userId);
  }
}

export default MessageService;
