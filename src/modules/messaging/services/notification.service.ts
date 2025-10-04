import logger from '../../../config/logger.js';
import ErrorHandlingService from './errorHandling.service.js';
import { SOCKET_EVENTS } from '../../../shared/socket-events.js';

/**
 * NotificationService - Handles message broadcasting and notifications (TypeScript port)
 * Behavior preserved from notificationService.js
 */
export class NotificationService {
  public io: any;
  public errorHandler: any;

  constructor(io: any) {
    this.io = io;
    this.errorHandler = new ErrorHandlingService();
  }

  /**
   * Broadcast new message to conversation participants
   */
  async broadcastNewMessage(
    conversationId: any,
    messageData: any,
    options: { senderSocketId?: string; recipientUserIds?: string[] } = {},
  ) {
    try {
      const roomName = `conversation:${conversationId}`;
      const { senderSocketId, recipientUserIds = [] } = options;

      const roomEmitter = senderSocketId
        ? this.io.to(roomName).except(senderSocketId)
        : this.io.to(roomName);

      // Emit to sockets already in the conversation room (excluding sender if requested)
      roomEmitter.emit(SOCKET_EVENTS.MESSAGE_NEW, messageData);
      roomEmitter.emit(SOCKET_EVENTS.MESSAGE_RECEIVED, messageData);

      const userRooms = new Set(
        (recipientUserIds || [])
          .filter((id) => typeof id === "string" && id.trim().length > 0)
          .map((id) => `user:${id}`),
      );

      for (const userRoom of userRooms) {
        this.io.to(userRoom).emit(SOCKET_EVENTS.MESSAGE_NEW, messageData);
        this.io.to(userRoom).emit(SOCKET_EVENTS.MESSAGE_RECEIVED, messageData);
      }

      (logger as any).debug("New message broadcasted", {
        conversationId,
        messageId: messageData?.id,
        recipientCount: userRooms.size,
      });
    } catch (error: any) {
      (logger as any).error("Error broadcasting new message:", error);
    }
  }

  /**
   * Broadcast conversation created event to participants
   */
  async broadcastConversationCreated(conversation: any, participants: any[]) {
    try {
      const conversationData = { id: conversation?.id, participants, createdAt: conversation?.created_at };
      participants.forEach((participant: any) => {
        this.io.to(participant?.id).emit(SOCKET_EVENTS.CONVERSATION_CREATED, { success: true, data: conversationData });
      });
      (logger as any).debug("Conversation created event broadcasted", { conversationId: conversation?.id, participantCount: participants?.length });
    } catch (error: any) {
      (logger as any).error("Error broadcasting conversation created:", error);
    }
  }

  /**
   * Broadcast message delivered status
   */
  async broadcastMessageDelivered(conversationId: any, messageIds: any[], userId: any, deliveredAt: any) {
    try {
      this.io.to(`conversation:${conversationId}`).emit(SOCKET_EVENTS.MESSAGE_DELIVERED, {
        userId,
        messageIds,
        conversationId,
        deliveredAt,
      });
      (logger as any).debug(`Broadcasted delivery status for ${messageIds?.length || 0} messages to conversation ${conversationId}`);
    } catch (error: any) {
      (logger as any).error("Error broadcasting message delivered status:", error);
    }
  }

  /**
   * Broadcast messages read event (3-arg variant used by handlers)
   */
  async broadcastMessagesRead(conversationId: any, messageIds: any[], userId: any) {
    try {
      const readAt = new Date().toISOString();
      this.io.to(`conversation:${conversationId}`).emit(SOCKET_EVENTS.MESSAGE_READ, {
        userId,
        messageIds,
        conversationId,
        readAt,
      });
      (logger as any).debug(`Broadcasted read status for ${messageIds?.length || 0} messages to conversation ${conversationId}`);
    } catch (error: any) {
      (logger as any).error("Error broadcasting message read status:", error);
    }
  }

  /**
   * Broadcast typing start using socket to exclude sender
   */
  async broadcastTypingStart(conversationId: any, userId: any, socket: any) {
    try {
      socket.to(`conversation:${conversationId}`).emit(SOCKET_EVENTS.TYPING_START, {
        userId,
        conversationId,
        timestamp: new Date().toISOString(),
      });
      (logger as any).debug(`Broadcasted typing start for user ${userId} in conversation ${conversationId}`);
    } catch (error: any) {
      (logger as any).error("Error broadcasting typing start:", error);
    }
  }

  /**
   * Broadcast typing stop using socket to exclude sender
   */
  async broadcastTypingStop(conversationId: any, userId: any, socket: any) {
    try {
      socket.to(`conversation:${conversationId}`).emit(SOCKET_EVENTS.TYPING_STOP, {
        userId,
        conversationId,
        timestamp: new Date().toISOString(),
      });
      (logger as any).debug(`Broadcasted typing stop for user ${userId} in conversation ${conversationId}`);
    } catch (error: any) {
      (logger as any).error("Error broadcasting typing stop:", error);
    }
  }

  /**
   * Notify user about new message directly (not in room)
   */
  async notifyUserNewMessage(recipientId: any, messageData: any, conversationInfo: any) {
    try {
      this.io.to(recipientId).emit(SOCKET_EVENTS.NEW_MESSAGE_NOTIFICATION, {
        success: true,
        data: { message: messageData, conversation: conversationInfo, timestamp: new Date().toISOString() },
      });
      (logger as any).debug("New message notification sent", { recipientId, messageId: messageData?.id, conversationId: conversationInfo?.id });
    } catch (error: any) {
      (logger as any).error("Error sending new message notification:", error);
    }
  }

  /**
   * Check if recipient is present in conversation room
   */
  async isRecipientInRoom(conversationId: any, recipientId: any) {
    try {
      const roomName = `conversation:${conversationId}`;
      const room = this.io.sockets.adapter.rooms.get(roomName);
      if (!room) return false;
      const recipientSockets = await this.io.in(recipientId).fetchSockets();
      for (const s of recipientSockets) {
        if (room.has(s.id)) return true;
      }
      return false;
    } catch (error: any) {
      (logger as any).error("Error checking recipient presence in room:", error);
      return false;
    }
  }

  /** Get socket instance for a user */
  async getUserSocket(userId: any) {
    try {
      const sockets = await this.io.in(userId).fetchSockets();
      return sockets.length > 0 ? sockets[0] : null;
    } catch (error: any) {
      (logger as any).error("Error getting user socket:", error);
      return null;
    }
  }

  /** Join user to conversation room */
  async joinConversationRoom(socket: any, conversationId: any) {
    try {
      const roomName = `conversation:${conversationId}`;
      await socket.join(roomName);
      (logger as any).debug("User joined conversation room", { userId: socket?.userId, conversationId, socketId: socket?.id });
    } catch (error: any) {
      (logger as any).error("Error joining conversation room:", error);
      throw error;
    }
  }

  /** Leave user from conversation room */
  async leaveConversationRoom(socket: any, conversationId: any) {
    try {
      const roomName = `conversation:${conversationId}`;
      await socket.leave(roomName);
      (logger as any).debug("User left conversation room", { userId: socket?.userId, conversationId, socketId: socket?.id });
    } catch (error: any) {
      (logger as any).error("Error leaving conversation room:", error);
      throw error;
    }
  }

  /** Broadcast user presence change in conversation */
  async broadcastPresenceChange(conversationId: any, userId: any, isOnline: boolean) {
    try {
      const roomName = `conversation:${conversationId}`;
      this.io.to(roomName).except(userId).emit(SOCKET_EVENTS.USER_PRESENCE_CHANGED, {
        success: true,
        data: { conversationId, userId, isOnline, timestamp: new Date().toISOString() },
      });
      (logger as any).debug("Presence change broadcasted", { conversationId, userId, isOnline });
    } catch (error: any) {
      (logger as any).error("Error broadcasting presence change:", error);
    }
  }

  /** Send success response to socket */
  sendSuccess(socket: any, event: string, data: any = {}, message: string = "Success") {
    try {
      socket.emit(event, { success: true, message, data, timestamp: new Date().toISOString() });
    } catch (error: any) {
      (logger as any).error("Error sending success response:", error);
    }
  }

  /** Send error response to socket */
  sendError(socket: any, event: string, message: string, code: string = "UNKNOWN_ERROR", details: any = {}) {
    try {
      socket.emit(event, { success: false, error: { message, code, details }, timestamp: new Date().toISOString() });
      (logger as any).warn("Error response sent", { userId: socket?.userId, event, message, code });
    } catch (error: any) {
      (logger as any).error("Error sending error response:", error);
    }
  }
}

export default NotificationService;

