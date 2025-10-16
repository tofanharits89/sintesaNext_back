/**
 * Socket Acknowledgment Handler
 * Implements bidirectional message acknowledgments
 * Client sends message -> Server acks -> Client acks delivery -> Server acks read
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

export interface MessageAck {
  messageId: string;
  clientId?: string; // Original clientId/tempId for client-side tracking
  serverId?: string; // Server-side message ID
  sequence?: number; // Sequence number for ordering
  timestamp: number;
  type: 'acknowledged' | 'delivered' | 'read' | 'failed';
  userId: string;
  conversationId: string;
}

export class AcknowledgmentHandler {
  private io: Server;
  private pendingAcks: Map<string, MessageAck> = new Map();
  private ackTimeouts: Map<string, NodeJS.Timeout> = new Map();

  constructor(io: Server) {
    this.io = io;
  }

  /**
   * Server acknowledges message was received and processed
   * Sent immediately after creating message in DB
   */
  sendAcknowledgment(ack: MessageAck): void {
    try {
      const recipientSocketId = `user:${ack.userId}`;

      logger.debug('[AckHandler] Sending acknowledgment', {
        messageId: ack.messageId,
        type: ack.type,
        recipientSocketId,
      });

      this.io.to(recipientSocketId).emit(SOCKET_EVENTS.MESSAGE_ACKNOWLEDGED, {
        messageId: ack.messageId,
        clientId: ack.clientId,
        serverId: ack.serverId,
        sequence: ack.sequence,
        timestamp: ack.timestamp,
        type: ack.type,
        conversationId: ack.conversationId,
      });

      // Track pending ack for timeout
      this.pendingAcks.set(ack.messageId, ack);
      this.setupAckTimeout(ack.messageId);
    } catch (error) {
      logger.error('[AckHandler] Error sending acknowledgment:', error);
    }
  }

  /**
   * Handle client delivery confirmation
   * Client confirms it received the message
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
      logger.info('[AckHandler] Received delivery confirmation from frontend', {
        messageId: data.messageId,
        userId: socket.user.id,
        conversationId: data.conversationId,
        hadPendingAck: this.pendingAcks.has(data.messageId),
      });

      // Emit delivery event to sender (through conversation room)
      socket.to(data.conversationId).emit(SOCKET_EVENTS.MESSAGE_DELIVERED, {
        messageId: data.messageId,
        deliveredAt: data.deliveredAt,
        deliveredBy: socket.user.id,
        conversationId: data.conversationId,
      });

      // Cleanup pending ack
      const hadAck = this.pendingAcks.has(data.messageId);
      this.pendingAcks.delete(data.messageId);
      this.clearAckTimeout(data.messageId);
      
      logger.info('[AckHandler] Cleared pending ack', {
        messageId: data.messageId,
        hadAck,
        remainingPending: this.pendingAcks.size,
      });
    } catch (error) {
      logger.error('[AckHandler] Error handling delivery confirmation:', error);
    }
  }

  /**
   * Handle client read confirmation
   * Client confirms it read the message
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
      logger.debug('[AckHandler] Received read confirmation', {
        messageCount: data.messageIds.length,
        userId: socket.user.id,
      });

      // Emit read event to other participants
      socket.to(data.conversationId).emit(SOCKET_EVENTS.MESSAGE_READ, {
        messageIds: data.messageIds,
        readBy: socket.user.id,
        readAt: data.readAt,
        conversationId: data.conversationId,
      });

      // Cleanup
      data.messageIds.forEach((id) => {
        this.pendingAcks.delete(id);
        this.clearAckTimeout(id);
      });
    } catch (error) {
      logger.error('[AckHandler] Error handling read confirmation:', error);
    }
  }

  /**
   * Handle acknowledgment timeout (ack not received from client)
   */
  private setupAckTimeout(messageId: string): void {
    // Clear existing timeout
    this.clearAckTimeout(messageId);

    // Set new timeout (10 seconds)
    const timeout = setTimeout(() => {
      const ack = this.pendingAcks.get(messageId);
      if (ack) {
        logger.warn('[AckHandler] Acknowledgment timeout - client did not respond to delivery confirmation', {
          messageId,
          type: ack.type,
          userId: ack.userId,
          conversationId: ack.conversationId,
          note: 'Frontend should send MESSAGE_DELIVERED back within 10 seconds',
        });
        this.pendingAcks.delete(messageId);
      }
    }, 10000);

    this.ackTimeouts.set(messageId, timeout);
  }

  /**
   * Clear acknowledgment timeout
   */
  private clearAckTimeout(messageId: string): void {
    const timeout = this.ackTimeouts.get(messageId);
    if (timeout) {
      clearTimeout(timeout);
      this.ackTimeouts.delete(messageId);
    }
  }

  /**
   * Get pending acknowledgments count (for monitoring)
   */
  getPendingCount(): number {
    return this.pendingAcks.size;
  }

  /**
   * Clear all pending acks (cleanup on shutdown)
   */
  clearAll(): void {
    this.ackTimeouts.forEach((timeout) => clearTimeout(timeout));
    this.ackTimeouts.clear();
    this.pendingAcks.clear();
  }
}

export default AcknowledgmentHandler;
