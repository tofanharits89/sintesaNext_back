import logger from '../../config/logger.js';

/**
 * Monitoring service for messaging operations
 * Handles logging, metrics collection, and performance tracking
 */
class MonitoringService {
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
   * @param {string} operation - Operation type
   * @param {Object} data - Operation data
   * @param {number} duration - Operation duration in ms
   */
  logOperation(operation, data, duration) {
    try {
      const logData = {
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
   * @param {Error} error - Error object
   * @param {string} operation - Operation that failed
   * @param {Object} context - Additional context
   */
  logError(error, operation, context = {}) {
    this.metrics.errors++;
    
    logger.error('Messaging operation failed', {
      operation,
      error: {
        message: error.message,
        code: error.code,
        stack: error.stack
      },
      context,
      timestamp: new Date().toISOString()
    });
  }

  /**
   * Log performance metrics
   * @param {string} operation - Operation name
   * @param {number} startTime - Operation start time
   * @param {Object} metadata - Additional metadata
   */
  logPerformance(operation, startTime, metadata = {}) {
    const duration = Date.now() - startTime;
    
    logger.debug('Performance metric', {
      operation,
      duration,
      metadata,
      timestamp: new Date().toISOString()
    });

    return duration;
  }

  /**
   * Get current metrics summary
   * @returns {Object} Metrics summary
   */
  getMetrics() {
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
  resetMetrics() {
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
   * @param {string} userId - User ID
   * @param {string} action - Action performed
   * @param {Object} details - Action details
   */
  logUserActivity(userId, action, details = {}) {
    logger.info('User activity', {
      userId,
      action,
      details,
      timestamp: new Date().toISOString()
    });
  }

  /**
   * Log system health check
   * @param {Object} healthData - Health check data
   */
  logHealthCheck(healthData) {
    logger.info('System health check', {
      ...healthData,
      metrics: this.getMetrics(),
      timestamp: new Date().toISOString()
    });
  }

  /**
   * Create a performance timer
   * @param {string} operation - Operation name
   * @returns {Function} Timer function to call when operation completes
   */
  createTimer(operation) {
    const startTime = Date.now();
    
    return (metadata = {}) => {
      return this.logPerformance(operation, startTime, metadata);
    };
  }

  /**
   * Wrap async function with monitoring
   * @param {Function} fn - Async function to wrap
   * @param {string} operation - Operation name
   * @returns {Function} Wrapped function
   */
  wrapAsync(fn, operation) {
    return async (...args) => {
      const timer = this.createTimer(operation);
      
      try {
        const result = await fn(...args);
        timer({ success: true });
        return result;
      } catch (error) {
        timer({ success: false, error: error.message });
        this.logError(error, operation, { args });
        throw error;
      }
    };
  }
}

export default MonitoringService;