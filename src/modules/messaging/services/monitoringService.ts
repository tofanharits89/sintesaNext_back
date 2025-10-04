import logger from '../../../config/logger.js';

/**
 * Operation types for monitoring
 */
export type OperationType = 
  | 'message_sent'
  | 'message_delivered'
  | 'message_read'
  | 'conversation_created'
  | 'error'
  | string;

/**
 * Metrics data interface
 */
export interface MetricsData {
  messagesSent: number;
  messagesDelivered: number;
  messagesRead: number;
  conversationsCreated: number;
  errors: number;
  responseTime: number[];
}

/**
 * Metrics summary interface
 */
export interface MetricsSummary {
  messagesSent: number;
  messagesDelivered: number;
  messagesRead: number;
  conversationsCreated: number;
  errors: number;
  averageResponseTime: number;
  uptime: number;
  timestamp: string;
}

/**
 * Log data interface
 */
export interface LogData {
  operation: string;
  duration?: number;
  timestamp: string;
  [key: string]: any;
}

/**
 * Error log data interface
 */
export interface ErrorLogData {
  operation: string;
  error: {
    message: string;
    code?: string | number;
    stack?: string;
  };
  context: Record<string, any>;
  timestamp: string;
}

/**
 * Performance log data interface
 */
export interface PerformanceLogData {
  operation: string;
  duration: number;
  metadata: Record<string, any>;
  timestamp: string;
}

/**
 * User activity log data interface
 */
export interface UserActivityLogData {
  userId: string;
  action: string;
  details: Record<string, any>;
  timestamp: string;
}

/**
 * Health check data interface
 */
export interface HealthCheckData {
  [key: string]: any;
  metrics?: MetricsSummary;
  timestamp?: string;
}

/**
 * Timer function type
 */
export type TimerFunction = (metadata?: Record<string, any>) => number;

/**
 * Async function wrapper type
 */
export type AsyncFunction<T extends any[], R> = (...args: T) => Promise<R>;

/**
 * Monitoring service for messaging operations
 * Handles logging, metrics collection, and performance tracking
 */
class MonitoringService {
  private metrics: MetricsData;
  private startTime: number;

  constructor() {
    this.metrics = {
      messagesSent: 0,
      messagesDelivered: 0,
      messagesRead: 0,
      conversationsCreated: 0,
      errors: 0,
      responseTime: []
    };
    
    this.startTime = Date.now();
  }

  /**
   * Log message operation with metrics
   * @param operation - Operation type
   * @param data - Operation data
   * @param duration - Operation duration in ms
   */
  logOperation(operation: OperationType, data: Record<string, any>, duration?: number): void {
    try {
      const logData: LogData = {
        operation,
        duration,
        timestamp: new Date().toISOString(),
        ...data
      };

      // Log based on operation type
      switch (operation) {
        case 'message_sent':
          this.metrics.messagesSent++;
          logger.info('Message sent', logData);
          break;
        case 'message_delivered':
          this.metrics.messagesDelivered++;
          logger.info('Message delivered', logData);
          break;
        case 'message_read':
          this.metrics.messagesRead++;
          logger.info('Message read', logData);
          break;
        case 'conversation_created':
          this.metrics.conversationsCreated++;
          logger.info('Conversation created', logData);
          break;
        case 'error':
          this.metrics.errors++;
          logger.error('Messaging error', logData);
          break;
        default:
          logger.debug('Messaging operation', logData);
      }

      // Track response time
      if (duration) {
        this.metrics.responseTime.push(duration);
        // Keep only last 100 response times
        if (this.metrics.responseTime.length > 100) {
          this.metrics.responseTime.shift();
        }
      }
    } catch (error) {
      logger.error('Error logging operation:', error);
    }
  }

  /**
   * Log error with context
   * @param error - Error object
   * @param operation - Operation that failed
   * @param context - Additional context
   */
  logError(error: Error, operation: string, context: Record<string, any> = {}): void {
    this.metrics.errors++;
    
    const errorLogData: ErrorLogData = {
      operation,
      error: {
        message: error.message,
        code: (error as any).code,
        stack: error.stack
      },
      context,
      timestamp: new Date().toISOString()
    };

    logger.error('Messaging operation failed', errorLogData);
  }

  /**
   * Log performance metrics
   * @param operation - Operation name
   * @param startTime - Operation start time
   * @param metadata - Additional metadata
   */
  logPerformance(operation: string, startTime: number, metadata: Record<string, any> = {}): number {
    const duration = Date.now() - startTime;
    
    const performanceLogData: PerformanceLogData = {
      operation,
      duration,
      metadata,
      timestamp: new Date().toISOString()
    };

    logger.debug('Performance metric', performanceLogData);

    return duration;
  }

  /**
   * Get current metrics summary
   * @returns Metrics summary
   */
  getMetrics(): MetricsSummary {
    const avgResponseTime = this.metrics.responseTime.length > 0
      ? this.metrics.responseTime.reduce((a, b) => a + b, 0) / this.metrics.responseTime.length
      : 0;

    const uptime = Date.now() - this.startTime;

    return {
      messagesSent: this.metrics.messagesSent,
      messagesDelivered: this.metrics.messagesDelivered,
      messagesRead: this.metrics.messagesRead,
      conversationsCreated: this.metrics.conversationsCreated,
      errors: this.metrics.errors,
      averageResponseTime: Math.round(avgResponseTime),
      uptime,
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Reset metrics counters
   */
  resetMetrics(): void {
    this.metrics = {
      messagesSent: 0,
      messagesDelivered: 0,
      messagesRead: 0,
      conversationsCreated: 0,
      errors: 0,
      responseTime: []
    };
    
    this.startTime = Date.now();
    
    logger.info('Messaging metrics reset');
  }

  /**
   * Log user activity
   * @param userId - User ID
   * @param action - Action performed
   * @param details - Action details
   */
  logUserActivity(userId: string, action: string, details: Record<string, any> = {}): void {
    const userActivityLogData: UserActivityLogData = {
      userId,
      action,
      details,
      timestamp: new Date().toISOString()
    };

    logger.info('User activity', userActivityLogData);
  }

  /**
   * Log system health check
   * @param healthData - Health check data
   */
  logHealthCheck(healthData: HealthCheckData): void {
    const healthLogData: HealthCheckData = {
      ...healthData,
      metrics: this.getMetrics(),
      timestamp: new Date().toISOString()
    };

    logger.info('System health check', healthLogData);
  }

  /**
   * Create a performance timer
   * @param operation - Operation name
   * @returns Timer function to call when operation completes
   */
  createTimer(operation: string): TimerFunction {
    const startTime = Date.now();
    
    return (metadata: Record<string, any> = {}): number => {
      return this.logPerformance(operation, startTime, metadata);
    };
  }

  /**
   * Wrap async function with monitoring
   * @param fn - Async function to wrap
   * @param operation - Operation name
   * @returns Wrapped function
   */
  wrapAsync<T extends any[], R>(fn: AsyncFunction<T, R>, operation: string): AsyncFunction<T, R> {
    return async (...args: T): Promise<R> => {
      const timer = this.createTimer(operation);
      
      try {
        const result = await fn(...args);
        timer({ success: true });
        return result;
      } catch (error) {
        timer({ success: false, error: (error as Error).message });
        this.logError(error as Error, operation, { args });
        throw error;
      }
    };
  }
}

export default MonitoringService;