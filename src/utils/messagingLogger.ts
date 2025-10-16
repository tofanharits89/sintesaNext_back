/**
 * Structured Logging Service for Messaging System
 * Provides consistent logging for debugging message flow
 */

import logger from '../config/logger.js';

export interface MessageFlowLog {
  step: 'send' | 'receive' | 'deliver' | 'read' | 'sync' | 'queue' | 'error' | 'cleanup';
  messageId?: string;
  tempId?: string;
  conversationId?: string;
  userId?: string;
  recipientId?: string;
  status?: 'pending' | 'sent' | 'delivered' | 'read' | 'failed';
  duration?: number;
  error?: string;
  retryCount?: number;
  success?: boolean;
  timestamp?: number;
  details?: Record<string, any>;
}

export class MessagingLogger {
  private static readonly PREFIX = '[MESSAGING]';
  private static readonly LOG_LEVEL = process.env.MESSAGING_LOG_LEVEL || 'info';

  /**
   * Log message flow event with structured data
   */
  static logFlow(log: MessageFlowLog): void {
    const context = this.buildContext(log);
    const message = this.buildMessage(log);

    switch (log.step) {
      case 'error':
      case 'cleanup':
        logger.warn(`${this.PREFIX} ${message}`, context);
        break;
      case 'send':
      case 'receive':
        logger.info(`${this.PREFIX} ${message}`, context);
        break;
      default:
        if (this.LOG_LEVEL === 'debug') {
          logger.debug(`${this.PREFIX} ${message}`, context);
        }
    }
  }

  /**
   * Log message send attempt
   */
  static logSend(data: {
    tempId?: string;
    conversationId: string;
    senderId: string;
    recipientId: string;
    contentLength: number;
  }): void {
    this.logFlow({
      step: 'send',
      tempId: data.tempId,
      conversationId: data.conversationId,
      userId: data.senderId,
      recipientId: data.recipientId,
      details: { contentLength: data.contentLength },
    });
  }

  /**
   * Log message sent successfully
   */
  static logSendSuccess(data: {
    messageId: string;
    tempId?: string;
    conversationId: string;
    senderId: string;
    duration: number;
  }): void {
    this.logFlow({
      step: 'send',
      messageId: data.messageId,
      tempId: data.tempId,
      conversationId: data.conversationId,
      userId: data.senderId,
      status: 'sent',
      duration: data.duration,
      success: true,
    });
  }

  /**
   * Log message send failure
   */
  static logSendError(data: {
    tempId?: string;
    conversationId: string;
    senderId: string;
    error: string;
    duration: number;
    retryCount?: number;
  }): void {
    this.logFlow({
      step: 'error',
      tempId: data.tempId,
      conversationId: data.conversationId,
      userId: data.senderId,
      error: data.error,
      duration: data.duration,
      retryCount: data.retryCount,
      success: false,
    });
  }

  /**
   * Log message delivery
   */
  static logDelivery(data: {
    messageId: string;
    conversationId: string;
    recipientId: string;
    duration?: number;
  }): void {
    this.logFlow({
      step: 'deliver',
      messageId: data.messageId,
      conversationId: data.conversationId,
      recipientId: data.recipientId,
      status: 'delivered',
      duration: data.duration,
    });
  }

  /**
   * Log message read status
   */
  static logRead(data: {
    messageIds: string[];
    conversationId: string;
    userId: string;
    duration?: number;
  }): void {
    this.logFlow({
      step: 'read',
      conversationId: data.conversationId,
      userId: data.userId,
      status: 'read',
      duration: data.duration,
      details: { messageCount: data.messageIds.length },
    });
  }

  /**
   * Log unread count sync
   */
  static logUnreadSync(data: {
    userId: string;
    conversationId?: string;
    totalCount: number;
    duration: number;
    drift?: number;
  }): void {
    const driftWarning = data.drift && data.drift > 0 ? ` [DRIFT: ${data.drift}]` : '';

    this.logFlow({
      step: 'sync',
      userId: data.userId,
      conversationId: data.conversationId,
      duration: data.duration,
      details: {
        totalCount: data.totalCount,
        drift: data.drift,
      },
      success: !data.drift || data.drift === 0,
    });

    if (driftWarning) {
      logger.warn(`${this.PREFIX} Unread count drift detected${driftWarning}`, {
        userId: data.userId,
        conversationId: data.conversationId,
      });
    }
  }

  /**
   * Log socket queue event
   */
  static logQueue(data: {
    action: 'enqueue' | 'dequeue' | 'retry' | 'flush';
    messageId?: string;
    queueSize: number;
    success: boolean;
    error?: string;
  }): void {
    this.logFlow({
      step: 'queue',
      messageId: data.messageId,
      details: {
        action: data.action,
        queueSize: data.queueSize,
      },
      success: data.success,
      error: data.error,
    });
  }

  /**
   * Log cleanup operation
   */
  static logCleanup(data: {
    type: 'listeners' | 'messages' | 'connections' | 'cache';
    itemsRemoved: number;
    duration: number;
  }): void {
    this.logFlow({
      step: 'cleanup',
      details: {
        type: data.type,
        itemsRemoved: data.itemsRemoved,
      },
      duration: data.duration,
    });
  }

  /**
   * Build log context object
   */
  private static buildContext(log: MessageFlowLog): Record<string, any> {
    const ctx: Record<string, any> = {
      step: log.step,
    };

    if (log.messageId) ctx.messageId = log.messageId;
    if (log.tempId) ctx.tempId = log.tempId;
    if (log.conversationId) ctx.conversationId = log.conversationId;
    if (log.userId) ctx.userId = log.userId;
    if (log.recipientId) ctx.recipientId = log.recipientId;
    if (log.status) ctx.status = log.status;
    if (log.duration !== undefined) ctx.durationMs = log.duration;
    if (log.retryCount !== undefined) ctx.retryCount = log.retryCount;
    if (log.error) ctx.error = log.error;
    if (log.success !== undefined) ctx.success = log.success;
    if (log.details) ctx.details = log.details;

    return ctx;
  }

  /**
   * Build human-readable message
   */
  private static buildMessage(log: MessageFlowLog): string {
    let msg = `Message ${log.step}`;

    if (log.status) msg += ` [${log.status.toUpperCase()}]`;
    if (log.success === false) msg += ' [FAILED]';
    if (log.duration !== undefined) msg += ` (${log.duration}ms)`;

    return msg;
  }

  /**
   * Get performance metrics summary
   */
  static getMetricsSummary(
    metrics: Array<{ duration: number; success: boolean }>,
  ): {
    total: number;
    success: number;
    failed: number;
    avgDuration: number;
    minDuration: number;
    maxDuration: number;
  } {
    const successful = metrics.filter((m) => m.success);
    const durations = successful.map((m) => m.duration);

    return {
      total: metrics.length,
      success: successful.length,
      failed: metrics.length - successful.length,
      avgDuration: durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : 0,
      minDuration: durations.length > 0 ? Math.min(...durations) : 0,
      maxDuration: durations.length > 0 ? Math.max(...durations) : 0,
    };
  }
}

export default MessagingLogger;
