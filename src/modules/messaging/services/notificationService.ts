import { Server as SocketIOServer, Socket } from 'socket.io';
import logger from '../../../config/logger.js';
import ErrorHandlingService from './errorHandlingService.js';
import { SOCKET_EVENTS } from '../../../shared/socket-events.js';

/**
 * Socket interface with user information
 */
interface AuthenticatedSocket extends Socket {
  userId?: string;
}

/**
 * Message data structure for notifications
 */
interface MessageData {
  id: string;
  content: string;
  senderId: string;
  conversationId: string;
  sequence: number;
  createdAt: string;
  messageType?: string;
  metadata?: Record<string, any>;
}

/**
 * Conversation information structure
 */
interface ConversationInfo {
  id: string;
  name?: string;
  type: string;
  participants: string[];
  createdAt: string;
  updatedAt: string;
}

/**
 * Notification data structure
 */
interface NotificationData {
  message: MessageData;
  conversation: ConversationInfo;
  timestamp: string;
}

/**
 * Socket response structure
 */
interface SocketResponse {
  success: boolean;
  message?: string;
  data?: any;
  error?: {
    message: string;
    code: string;
    details?: Record<string, any>;
  };
  timestamp: string;
}

/**
 * Error response structure for callbacks
 */
interface CallbackErrorResponse {
  success: false;
  error: {
    message: string;
    code: number;
  };
}

/**
 * Presence change data structure
 */
interface PresenceChangeData {
  conversationId: string;
  userId: string;
  isOnline: boolean;
  timestamp: string;
}

/**
 * Typing event data structure
 */
interface TypingEventData {
  userId: string;
  conversationId: string;
  timestamp: string;
}

/**
 * Message read event data structure
 */
interface MessageReadEventData {
  userId: string;
  messageIds: string[];
  conversationId: string;
  readAt: string;
}

/**
 * NotificationService handles real-time notifications and socket communications
 * for the messaging system
 */
class NotificationService {
  private io: SocketIOServer;
  private errorHandler: ErrorHandlingService;

  /**
   * Initialize notification service
   * @param io - Socket.IO server instance
   */
  constructor(io: SocketIOServer) {
    this.io = io;
    this.errorHandler = new ErrorHandlingService();
  }

  /**
   * Broadcast new message to conversation participants
   * @param conversationId - Conversation ID
   * @param messageData - Message data
   * @param senderId - Sender user ID
   * @returns Promise<void>
   */
  async broadcastNewMessage(
    conversationId: string,
    messageData: MessageData,
    senderId: string
  ): Promise<void> {
    try {
      const roomName = `conversation:${conversationId}`;

      // Broadcast to all users in the conversation except sender
      this.io.to(roomName).except(senderId).emit(SOCKET_EVENTS.MESSAGE_SENT, {
        success: true,
        data: messageData,
        timestamp: new Date().toISOString(),
      });

      logger.debug('New message broadcasted to conversation', {
        conversationId,
        messageId: messageData.id,
        senderId,
      });
    } catch (error) {
      logger.error('Error broadcasting new message:', error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Broadcast conversation creation to participants
   * @param conversationData - Conversation data
   * @param participantIds - Array of participant user IDs
   * @returns Promise<void>
   */
  async broadcastConversationCreated(
    conversationData: ConversationInfo,
    participantIds: string[]
  ): Promise<void> {
    try {
      // Send to each participant
      participantIds.forEach((participantId) => {
        this.io.to(participantId).emit(SOCKET_EVENTS.CONVERSATION_CREATED, {
          success: true,
          data: conversationData,
          timestamp: new Date().toISOString(),
        });
      });

      logger.debug('Conversation creation broadcasted', {
        conversationId: conversationData.id,
        participantCount: participantIds.length,
      });
    } catch (error) {
      logger.error('Error broadcasting conversation creation:', error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Broadcast message delivery status
   * @param conversationId - Conversation ID
   * @param messageIds - Array of message IDs
   * @param userId - User ID who received the messages
   * @returns Promise<void>
   */
  async broadcastMessageDelivered(
    conversationId: string,
    messageIds: string[],
    userId: string
  ): Promise<void> {
    try {
      const deliveredAt = new Date().toISOString();

      this.io.to(`conversation:${conversationId}`).emit(SOCKET_EVENTS.MESSAGE_DELIVERED, {
        userId,
        messageIds,
        conversationId,
        deliveredAt,
      });

      logger.debug(
        `Broadcasted delivery status for ${messageIds.length} messages to conversation ${conversationId}`
      );
    } catch (error) {
      logger.error('Error broadcasting message delivery:', error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Notify user about new message when they're not in the conversation room
   * @param recipientId - Recipient user ID
   * @param messageData - Message data
   * @param conversationInfo - Conversation information
   * @returns Promise<void>
   */
  async notifyUserNewMessage(
    recipientId: string,
    messageData: MessageData,
    conversationInfo: ConversationInfo
  ): Promise<void> {
    try {
      // Send direct notification to user
      this.io.to(recipientId).emit(SOCKET_EVENTS.NEW_MESSAGE_NOTIFICATION, {
        success: true,
        data: {
          message: messageData,
          conversation: conversationInfo,
          timestamp: new Date().toISOString(),
        } as NotificationData,
      });

      logger.debug('New message notification sent', {
        recipientId,
        messageId: messageData.id,
        conversationId: conversationInfo.id,
      });
    } catch (error) {
      logger.error('Error sending new message notification:', error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Check if recipient is present in conversation room
   * @param conversationId - Conversation ID
   * @param recipientId - Recipient user ID
   * @returns Promise<boolean> True if recipient is in room
   */
  async isRecipientInRoom(conversationId: string, recipientId: string): Promise<boolean> {
    try {
      const roomName = `conversation:${conversationId}`;
      const room = this.io.sockets.adapter.rooms.get(roomName);

      if (!room) {
        return false;
      }

      // Check if recipient socket is in the room
      const recipientSockets = await this.io.in(recipientId).fetchSockets();

      for (const socket of recipientSockets) {
        if (room.has(socket.id)) {
          return true;
        }
      }

      return false;
    } catch (error) {
      logger.error('Error checking recipient presence in room:', error);
      return false;
    }
  }

  /**
   * Get socket instance for a user
   * @param userId - User ID
   * @returns Promise<Socket|null> Socket instance if found
   */
  async getUserSocket(userId: string): Promise<any | null> {
    try {
      const sockets = await this.io.in(userId).fetchSockets();
      return sockets.length > 0 ? sockets[0] : null;
    } catch (error) {
      logger.error('Error getting user socket:', error);
      return null;
    }
  }

  /**
   * Join user to conversation room
   * @param socket - Socket instance
   * @param conversationId - Conversation ID
   * @returns Promise<void>
   */
  async joinConversationRoom(socket: AuthenticatedSocket, conversationId: string): Promise<void> {
    try {
      const roomName = `conversation:${conversationId}`;
      await socket.join(roomName);

      logger.debug('User joined conversation room', {
        userId: socket.userId,
        conversationId,
        socketId: socket.id,
      });
    } catch (error) {
      logger.error('Error joining conversation room:', error);
      throw error;
    }
  }

  /**
   * Leave user from conversation room
   * @param socket - Socket instance
   * @param conversationId - Conversation ID
   * @returns Promise<void>
   */
  async leaveConversationRoom(socket: AuthenticatedSocket, conversationId: string): Promise<void> {
    try {
      const roomName = `conversation:${conversationId}`;
      await socket.leave(roomName);

      logger.debug('User left conversation room', {
        userId: socket.userId,
        conversationId,
        socketId: socket.id,
      });
    } catch (error) {
      logger.error('Error leaving conversation room:', error);
      throw error;
    }
  }

  /**
   * Broadcast user presence change in conversation
   * @param conversationId - Conversation ID
   * @param userId - User ID
   * @param isOnline - Online status
   * @returns Promise<void>
   */
  async broadcastPresenceChange(
    conversationId: string,
    userId: string,
    isOnline: boolean
  ): Promise<void> {
    try {
      const roomName = `conversation:${conversationId}`;

      this.io
        .to(roomName)
        .except(userId)
        .emit(SOCKET_EVENTS.USER_PRESENCE_CHANGED, {
          success: true,
          data: {
            conversationId,
            userId,
            isOnline,
            timestamp: new Date().toISOString(),
          } as PresenceChangeData,
        });

      logger.debug('Presence change broadcasted', {
        conversationId,
        userId,
        isOnline,
      });
    } catch (error) {
      logger.error('Error broadcasting presence change:', error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Send success response to socket
   * @param socket - Socket instance
   * @param event - Event name
   * @param data - Response data
   * @param message - Success message
   * @returns void
   */
  sendSuccess(
    socket: Socket,
    event: string,
    data: any = {},
    message: string = 'Success'
  ): void {
    try {
      socket.emit(event, {
        success: true,
        message,
        data,
        timestamp: new Date().toISOString(),
      } as SocketResponse);
    } catch (error) {
      logger.error('Error sending success response:', error);
    }
  }

  /**
   * Send error response to socket
   * @param socket - Socket instance
   * @param event - Event name
   * @param message - Error message
   * @param code - Error code
   * @param details - Error details
   * @returns void
   */
  sendSocketError(
    socket: Socket,
    event: string,
    message: string,
    code: string = 'UNKNOWN_ERROR',
    details: Record<string, any> = {}
  ): void {
    try {
      socket.emit(event, {
        success: false,
        error: {
          message,
          code,
          details,
        },
        timestamp: new Date().toISOString(),
      } as SocketResponse);

      logger.warn('Error response sent', {
        userId: (socket as AuthenticatedSocket).userId,
        event,
        message,
        code,
      });
    } catch (error) {
      logger.error('Error sending error response:', error);
    }
  }

  /**
   * Send error response via callback
   * @param callback - Socket callback function
   * @param message - Error message
   * @param code - Error code
   */
  sendCallbackError(
    callback: ((response: CallbackErrorResponse) => void) | undefined,
    message: string,
    code: number = 400
  ): void {
    if (typeof callback === 'function') {
      callback({
        success: false,
        error: {
          message,
          code,
        },
      });
    }
  }

  /**
   * Broadcast message read status
   * @param conversationId - Conversation ID
   * @param messageIds - Array of message IDs
   * @param userId - User ID
   */
  async broadcastMessagesRead(
    conversationId: string,
    messageIds: string[],
    userId: string
  ): Promise<void> {
    try {
      const readAt = new Date().toISOString();

      this.io.to(`conversation:${conversationId}`).emit(SOCKET_EVENTS.MESSAGE_READ, {
        userId,
        messageIds,
        conversationId,
        readAt,
      } as MessageReadEventData);

      logger.debug(
        `Broadcasted read status for ${messageIds.length} messages to conversation ${conversationId}`
      );
    } catch (error) {
      logger.error('Error broadcasting message read status:', error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Broadcast typing start event
   * @param conversationId - Conversation ID
   * @param userId - User ID
   * @param socket - Socket instance (to exclude sender)
   */
  async broadcastTypingStart(
    conversationId: string,
    userId: string,
    socket: Socket
  ): Promise<void> {
    try {
      socket.to(`conversation:${conversationId}`).emit(SOCKET_EVENTS.TYPING_START, {
        userId,
        conversationId,
        timestamp: new Date().toISOString(),
      } as TypingEventData);

      logger.debug(`Broadcasted typing start for user ${userId} in conversation ${conversationId}`);
    } catch (error) {
      logger.error('Error broadcasting typing start:', error);
      // Don't throw - this is best effort
    }
  }

  /**
   * Broadcast typing stop event
   * @param conversationId - Conversation ID
   * @param userId - User ID
   * @param socket - Socket instance (to exclude sender)
   */
  async broadcastTypingStop(
    conversationId: string,
    userId: string,
    socket: Socket
  ): Promise<void> {
    try {
      socket.to(`conversation:${conversationId}`).emit(SOCKET_EVENTS.TYPING_STOP, {
        userId,
        conversationId,
        timestamp: new Date().toISOString(),
      } as TypingEventData);

      logger.debug(`Broadcasted typing stop for user ${userId} in conversation ${conversationId}`);
    } catch (error) {
      logger.error('Error broadcasting typing stop:', error);
      // Don't throw - this is best effort
    }
  }
}

export default NotificationService;
export {
  NotificationService,
  type MessageData,
  type ConversationInfo,
  type NotificationData,
  type SocketResponse,
  type AuthenticatedSocket,
  type PresenceChangeData,
  type TypingEventData,
  type MessageReadEventData,
};