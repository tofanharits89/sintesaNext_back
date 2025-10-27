/**
 * Simplified Acknowledgment Handler
 * Uses Socket.IO's built-in acknowledgment callbacks instead of custom tracking
 */

import { Server, Socket } from 'socket.io';
import logger from '../config/logger.js';
import { SOCKET_EVENTS } from '../types/socket-events.js';

type AuthenticatedSocket = Socket & {
  user: {
    id: string;
    username: string;
    name: string;
    role: string;
  };
};

/**
 * Simple acknowledgment using Socket.IO callbacks
 * Much simpler than custom Map-based tracking
 */
export class SimpleAcknowledgmentHandler {
  private io: Server;

  constructor(io: Server) {
    this.io = io;
  }

  /**
   * Handle message read confirmation from client
   * Simplified - just emit event to other participants
   */
  handleReadConfirmation(
    socket: AuthenticatedSocket,
    data: {
      messageIds: string[];
      conversationId: string;
      readAt: number;
    },
  ): void {
    try {
      logger.debug('[SimpleAck] Received read confirmation', {
        messageCount: data.messageIds.length,
        userId: socket.user.id,
      });

      // Emit read event to other participants in the conversation
      socket.to(data.conversationId).emit(SOCKET_EVENTS.MESSAGE_READ, {
        messageIds: data.messageIds,
        readBy: socket.user.id,
        readAt: data.readAt,
        conversationId: data.conversationId,
      });

      logger.debug('[SimpleAck] Broadcast read confirmation to conversation', {
        conversationId: data.conversationId,
        readBy: socket.user.id,
      });
    } catch (error) {
      logger.error('[SimpleAck] Error handling read confirmation:', error);
    }
  }

  /**
   * Handle message delivery confirmation from client
   * Simplified - just emit event
   */
  handleDeliveryConfirmation(
    socket: AuthenticatedSocket,
    data: {
      messageId: string;
      conversationId: string;
      deliveredAt: number;
    },
  ): void {
    try {
      logger.debug('[SimpleAck] Received delivery confirmation', {
        messageId: data.messageId,
        userId: socket.user.id,
      });

      // Emit delivery event to sender
      socket.to(data.conversationId).emit(SOCKET_EVENTS.MESSAGE_DELIVERED, {
        messageId: data.messageId,
        deliveredAt: data.deliveredAt,
        deliveredBy: socket.user.id,
        conversationId: data.conversationId,
      });
    } catch (error) {
      logger.error('[SimpleAck] Error handling delivery confirmation:', error);
    }
  }
}

export default SimpleAcknowledgmentHandler;
