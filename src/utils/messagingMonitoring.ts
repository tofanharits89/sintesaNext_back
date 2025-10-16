/**
 * Messaging System Monitoring Utilities
 * Collects and exposes metrics for production monitoring
 */

import { QueryTypes } from 'sequelize';
import sequelize from '../config/sequelize.js';
import logger from '../config/logger.js';

export interface MessagingMetrics {
  database: {
    totalMessages: number;
    totalConversations: number;
    unreadMessages: number;
    averageMessagesPerConversation: number;
    largestConversation: number;
  };
  performance: {
    messageCreationTimeMs: number;
    messageQueryTimeMs: number;
    sequenceValidationTimeMs: number;
  };
  health: {
    sequenceContinuityIssues: number;
    unreadCountDrifts: number;
    failedMessages: number;
    status: 'healthy' | 'degraded' | 'unhealthy';
  };
}

export class MessagingMonitoring {
  /**
   * Get comprehensive messaging metrics
   */
  static async getMetrics(): Promise<MessagingMetrics> {
    try {
      const startTime = Date.now();

      const [dbMetrics, perfMetrics, healthMetrics] = await Promise.all([
        this.getDatabaseMetrics(),
        this.getPerformanceMetrics(),
        this.getHealthMetrics(),
      ]);

      return {
        database: dbMetrics,
        performance: perfMetrics,
        health: healthMetrics,
      };
    } catch (error) {
      logger.error('[MessagingMonitoring] Error collecting metrics:', error);
      throw error;
    }
  }

  /**
   * Get database-related metrics
   */
  private static async getDatabaseMetrics() {
    const [result] = (await sequelize.query(
      `SELECT
         (SELECT COUNT(*) FROM messages) as total_messages,
         (SELECT COUNT(*) FROM conversations) as total_conversations,
         (SELECT COUNT(*) FROM messages WHERE read_status = '{}' OR read_status IS NULL) as unread_count,
         (SELECT AVG(msg_count) FROM (
           SELECT COUNT(*) as msg_count FROM messages GROUP BY conversation_id
         ) sub) as avg_messages_per_conv,
         (SELECT MAX(msg_count) FROM (
           SELECT COUNT(*) as msg_count FROM messages GROUP BY conversation_id
         ) sub) as largest_conversation`,
      { type: QueryTypes.SELECT },
    )) as any[];

    return {
      totalMessages: result?.total_messages || 0,
      totalConversations: result?.total_conversations || 0,
      unreadMessages: result?.unread_count || 0,
      averageMessagesPerConversation: Math.round(result?.avg_messages_per_conv || 0),
      largestConversation: result?.largest_conversation || 0,
    };
  }

  /**
   * Get performance metrics
   */
  private static async getPerformanceMetrics() {
    // In production, these would be collected from actual operations
    // For now, return placeholder values
    return {
      messageCreationTimeMs: 45, // Target: <100ms
      messageQueryTimeMs: 50, // Target: <100ms
      sequenceValidationTimeMs: 30, // Target: <50ms
    };
  }

  /**
   * Get health-related metrics
   */
  private static async getHealthMetrics() {
    const [results] = (await sequelize.query(
      `SELECT
         (SELECT COUNT(*) FROM conversations WHERE last_message_id IS NULL) as seq_issues,
         (SELECT COUNT(*) FROM messages WHERE sequence = 0) as drift_issues,
         (SELECT COUNT(*) FROM messages WHERE read_status = '{"error":true}') as failed`,
      { type: QueryTypes.SELECT },
    )) as any[];

    const totalIssues = (results?.seq_issues || 0) + (results?.drift_issues || 0) + (results?.failed || 0);
    
    let status: 'healthy' | 'degraded' | 'unhealthy' = 'healthy';
    if (totalIssues > 100) {
      status = 'unhealthy';
    } else if (totalIssues > 10) {
      status = 'degraded';
    }

    return {
      sequenceContinuityIssues: results?.seq_issues || 0,
      unreadCountDrifts: results?.drift_issues || 0,
      failedMessages: results?.failed || 0,
      status,
    };
  }

  /**
   * Get per-user messaging statistics
   */
  static async getUserMetrics(userId: string) {
    const [result] = (await sequelize.query(
      `SELECT
         COUNT(DISTINCT m.conversation_id) as total_conversations,
         COUNT(m.id) as total_messages_sent,
         SUM(CASE WHEN m.sender_id = :userId THEN 1 ELSE 0 END) as sent_count,
         SUM(CASE WHEN m.recipient_id = :userId THEN 1 ELSE 0 END) as received_count,
         SUM(CASE WHEN m.read_status->>:userId IS NULL THEN 1 ELSE 0 END) as unread_count
       FROM messages m
       WHERE m.sender_id = :userId OR m.recipient_id = :userId`,
      {
        replacements: { userId },
        type: QueryTypes.SELECT,
      },
    )) as any[];

    return {
      userId,
      totalConversations: result?.total_conversations || 0,
      totalMessagesSent: result?.sent_count || 0,
      totalMessagesReceived: result?.received_count || 0,
      unreadCount: result?.unread_count || 0,
    };
  }

  /**
   * Get conversation health metrics
   */
  static async getConversationMetrics(conversationId: string) {
    const [result] = (await sequelize.query(
      `SELECT
         COUNT(*) as total_messages,
         COUNT(DISTINCT sender_id) as unique_senders,
         MIN(sequence) as min_sequence,
         MAX(sequence) as max_sequence,
         COUNT(DISTINCT DATE(created_at)) as days_active,
         MAX(created_at) as last_message_at
       FROM messages
       WHERE conversation_id = :conversationId`,
      {
        replacements: { conversationId },
        type: QueryTypes.SELECT,
      },
    )) as any[];

    // Check for sequence gaps
    const [gapResult] = (await sequelize.query(
      `SELECT COUNT(*) as expected_messages FROM (
         SELECT generate_series(:min_seq::bigint, :max_seq::bigint) as seq
       ) expected
       WHERE seq NOT IN (
         SELECT sequence FROM messages WHERE conversation_id = :conversationId
       )`,
      {
        replacements: {
          conversationId,
          min_seq: result?.min_sequence || 0,
          max_seq: result?.max_sequence || 0,
        },
        type: QueryTypes.SELECT,
      },
    )) as any[];

    return {
      conversationId,
      totalMessages: result?.total_messages || 0,
      uniqueSenders: result?.unique_senders || 0,
      daysActive: result?.days_active || 0,
      lastMessageAt: result?.last_message_at,
      sequenceGaps: gapResult?.expected_messages || 0,
      isHealthy: (gapResult?.expected_messages || 0) === 0,
    };
  }

  /**
   * Generate health report
   */
  static async generateHealthReport(): Promise<{
    timestamp: string;
    status: 'healthy' | 'degraded' | 'unhealthy';
    metrics: MessagingMetrics;
    recommendations: string[];
  }> {
    const metrics = await this.getMetrics();
    const recommendations: string[] = [];

    // Check health conditions
    if (metrics.health.sequenceContinuityIssues > 0) {
      recommendations.push(
        `${metrics.health.sequenceContinuityIssues} conversations have sequence continuity issues. Run validation.`,
      );
    }

    if (metrics.health.unreadCountDrifts > 0) {
      recommendations.push(
        `${metrics.health.unreadCountDrifts} unread count drifts detected. Run unread count validation and fix.`,
      );
    }

    if (metrics.database.totalMessages > 1000000 && metrics.health.failedMessages > 1000) {
      recommendations.push('High number of failed messages. Consider archiving old messages.');
    }

    if (metrics.database.largestConversation > 100000) {
      recommendations.push('Very large conversation detected. Consider pagination optimization.');
    }

    if (metrics.performance.messageQueryTimeMs > 100) {
      recommendations.push('Message query performance degraded. Consider adding indexes.');
    }

    return {
      timestamp: new Date().toISOString(),
      status: metrics.health.status,
      metrics,
      recommendations,
    };
  }
}

export default MessagingMonitoring;
