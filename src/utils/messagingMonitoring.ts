import { getConnectionStats } from '../socket/handlers.js';
import logger from '../config/logger.js';

/**
 * Minimal MessagingMonitoring utility
 * Retained to satisfy diagnostics routes without the previous heavy implementation.
 */
class MessagingMonitoring {
  static async generateHealthReport() {
    try {
      const socketStats = getConnectionStats();
      return {
        socket: socketStats,
        timestamp: new Date().toISOString(),
      };
    } catch (e) {
      logger.warn('[MessagingMonitoring] generateHealthReport failed', { error: (e as any)?.message });
      return { socket: null, timestamp: new Date().toISOString() };
    }
  }

  static async getMetrics() {
    const socketStats = getConnectionStats();
    return {
      connections: socketStats?.totalConnections ?? 0,
      timestamp: new Date().toISOString(),
    };
  }

  static async getUserMetrics(userId: string) {
    const socketStats = getConnectionStats();
    const isConnected = (socketStats?.connectedUsers || []).some((u: any) => u?.user?.id === userId);
    return { userId, isConnected, timestamp: new Date().toISOString() };
  }

  static async getConversationMetrics(conversationId: string) {
    const socketStats = getConnectionStats();
    const rooms = socketStats?.conversationRooms || {};
    const members = Array.isArray(rooms[conversationId]) ? rooms[conversationId].length : Object.keys(rooms[conversationId] || {}).length || 0;
    return { conversationId, members, timestamp: new Date().toISOString() };
  }
}

export default MessagingMonitoring;

