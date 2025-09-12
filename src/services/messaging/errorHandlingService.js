import logger from '../../config/logger.js';

/**
 * Error handling service for messaging operations
 * Provides centralized error handling, validation, and standardized error responses
 */
class ErrorHandlingService {
  constructor() {
    this.errorCodes = {
      VALIDATION_ERROR: 'VALIDATION_ERROR',
      CONVERSATION_NOT_FOUND: 'CONVERSATION_NOT_FOUND',
      PARTICIPANT_NOT_FOUND: 'PARTICIPANT_NOT_FOUND',
      MESSAGE_NOT_FOUND: 'MESSAGE_NOT_FOUND',
      UNAUTHORIZED_ACCESS: 'UNAUTHORIZED_ACCESS',
      DUPLICATE_MESSAGE: 'DUPLICATE_MESSAGE',
      RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',
      DATABASE_ERROR: 'DATABASE_ERROR',
      SOCKET_ERROR: 'SOCKET_ERROR',
      INTERNAL_ERROR: 'INTERNAL_ERROR'
    };

    this.errorMessages = {
      [this.errorCodes.VALIDATION_ERROR]: 'Invalid input data provided',
      [this.errorCodes.CONVERSATION_NOT_FOUND]: 'Conversation not found',
      [this.errorCodes.PARTICIPANT_NOT_FOUND]: 'Participant not found in conversation',
      [this.errorCodes.MESSAGE_NOT_FOUND]: 'Message not found',
      [this.errorCodes.UNAUTHORIZED_ACCESS]: 'Unauthorized access to resource',
      [this.errorCodes.DUPLICATE_MESSAGE]: 'Duplicate message detected',
      [this.errorCodes.RATE_LIMIT_EXCEEDED]: 'Rate limit exceeded, please try again later',
      [this.errorCodes.DATABASE_ERROR]: 'Database operation failed',
      [this.errorCodes.SOCKET_ERROR]: 'Socket communication error',
      [this.errorCodes.INTERNAL_ERROR]: 'Internal server error'
    };
  }

  /**
   * Create a standardized error object
   * @param {string} code - Error code
   * @param {string} message - Custom error message (optional)
   * @param {Object} details - Additional error details (optional)
   * @param {Error} originalError - Original error object (optional)
   * @returns {Object} Standardized error object
   */
  createError(code, message = null, details = {}, originalError = null) {
    const error = {
      code,
      message: message || this.errorMessages[code] || 'Unknown error',
      timestamp: new Date().toISOString(),
      details
    };

    if (originalError) {
      error.originalMessage = originalError.message;
      error.stack = originalError.stack;
    }

    return error;
  }

  /**
   * Handle and log errors with appropriate severity
   * @param {Error|Object} error - Error object
   * @param {string} context - Context where error occurred
   * @param {Object} metadata - Additional metadata for logging
   * @returns {Object} Processed error object
   */
  handleError(error, context = 'messaging', metadata = {}) {
    const errorId = this.generateErrorId();
    
    let processedError;
    
    if (error.code && this.errorCodes[error.code]) {
      // Already a standardized error
      processedError = { ...error, errorId };
    } else {
      // Convert to standardized error
      processedError = this.createError(
        this.errorCodes.INTERNAL_ERROR,
        error.message,
        { context, ...metadata },
        error
      );
      processedError.errorId = errorId;
    }

    // Log error with appropriate severity
    this.logError(processedError, context, metadata);

    return processedError;
  }

  /**
   * Validate message content
   * @param {string} content - Message content
   * @param {number} maxLength - Maximum allowed length
   * @returns {Object|null} Validation error or null if valid
   */
  validateMessageContent(content, maxLength = 5000) {
    if (!content || typeof content !== 'string') {
      return this.createError(
        this.errorCodes.VALIDATION_ERROR,
        'Message content is required and must be a string'
      );
    }

    if (content.trim().length === 0) {
      return this.createError(
        this.errorCodes.VALIDATION_ERROR,
        'Message content cannot be empty'
      );
    }

    if (content.length > maxLength) {
      return this.createError(
        this.errorCodes.VALIDATION_ERROR,
        `Message content exceeds maximum length of ${maxLength} characters`
      );
    }

    return null;
  }

  /**
   * Validate conversation ID
   * @param {string} conversationId - Conversation ID (UUID)
   * @returns {Object|null} Validation error or null if valid
   */
  validateConversationId(conversationId) {
    // Check if conversationId exists and is a non-empty string
    if (!conversationId || typeof conversationId !== 'string' || conversationId.trim().length === 0) {
      return this.createError(
        this.errorCodes.VALIDATION_ERROR,
        'Valid conversation ID is required'
      );
    }
    
    // Optional: Validate UUID format (36 characters with hyphens)
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(conversationId)) {
      return this.createError(
        this.errorCodes.VALIDATION_ERROR,
        'Valid conversation ID format is required'
      );
    }
    
    return null;
  }

  /**
   * Validate user ID
   * @param {string} userId - User ID (UUID)
   * @returns {Object|null} Validation error or null if valid
   */
  validateUserId(userId) {
    // Check if userId exists and is a non-empty string
    if (!userId || typeof userId !== 'string' || userId.trim().length === 0) {
      return this.createError(
        this.errorCodes.VALIDATION_ERROR,
        'Valid user ID is required'
      );
    }
    
    // Optional: Validate UUID format (36 characters with hyphens)
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(userId)) {
      return this.createError(
        this.errorCodes.VALIDATION_ERROR,
        'Valid user ID format is required'
      );
    }
    
    return null;
  }

  /**
   * Validate message IDs array
   * @param {Array} messageIds - Array of message IDs (UUIDs)
   * @returns {Object|null} Validation error or null if valid
   */
  validateMessageIds(messageIds) {
    if (!Array.isArray(messageIds) || messageIds.length === 0) {
      return this.createError(
        this.errorCodes.VALIDATION_ERROR,
        'Message IDs must be a non-empty array'
      );
    }

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    
    for (const id of messageIds) {
      if (!id || typeof id !== 'string' || !uuidRegex.test(id)) {
        return this.createError(
          this.errorCodes.VALIDATION_ERROR,
          'All message IDs must be valid UUIDs'
        );
      }
    }

    return null;
  }

  /**
   * Handle database errors
   * @param {Error} error - Database error
   * @param {string} operation - Database operation that failed
   * @returns {Object} Standardized error object
   */
  handleDatabaseError(error, operation = 'database operation') {
    logger.error(`Database error during ${operation}:`, {
      message: error.message,
      code: error.code,
      errno: error.errno,
      sqlState: error.sqlState,
      sqlMessage: error.sqlMessage
    });

    return this.createError(
      this.errorCodes.DATABASE_ERROR,
      `Failed to ${operation}`,
      { operation },
      error
    );
  }

  /**
   * Handle socket errors
   * @param {Error} error - Socket error
   * @param {string} event - Socket event that failed
   * @returns {Object} Standardized error object
   */
  handleSocketError(error, event = 'socket operation') {
    logger.error(`Socket error during ${event}:`, {
      message: error.message,
      event
    });

    return this.createError(
      this.errorCodes.SOCKET_ERROR,
      `Socket error during ${event}`,
      { event },
      error
    );
  }

  /**
   * Send standardized error response via socket callback
   * @param {Function} callback - Socket callback function
   * @param {Object} error - Error object
   */
  sendErrorResponse(callback, error) {
    if (typeof callback === 'function') {
      callback({
        success: false,
        error: {
          code: error.code,
          message: error.message,
          timestamp: error.timestamp,
          errorId: error.errorId
        }
      });
    }
  }

  /**
   * Send standardized success response via socket callback
   * @param {Function} callback - Socket callback function
   * @param {Object} data - Response data
   * @param {string} message - Success message
   */
  sendSuccessResponse(callback, data = {}, message = 'Operation completed successfully') {
    if (typeof callback === 'function') {
      callback({
        success: true,
        message,
        data,
        timestamp: new Date().toISOString()
      });
    }
  }

  /**
   * Wrap async operations with error handling
   * @param {Function} operation - Async operation to wrap
   * @param {string} context - Context for error logging
   * @returns {Function} Wrapped operation
   */
  wrapAsyncOperation(operation, context) {
    return async (...args) => {
      try {
        return await operation(...args);
      } catch (error) {
        throw this.handleError(error, context);
      }
    };
  }

  /**
   * Generate unique error ID for tracking
   * @returns {string} Unique error ID
   */
  generateErrorId() {
    return `err_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Log error with appropriate severity and context
   * @param {Object} error - Error object
   * @param {string} context - Error context
   * @param {Object} metadata - Additional metadata
   */
  logError(error, context, metadata) {
    const logData = {
      errorId: error.errorId,
      code: error.code,
      message: error.message,
      context,
      timestamp: error.timestamp,
      ...metadata
    };

    // Log with different severity based on error type
    if (error.code === this.errorCodes.VALIDATION_ERROR) {
      logger.warn('Validation error:', logData);
    } else if (error.code === this.errorCodes.RATE_LIMIT_EXCEEDED) {
      logger.warn('Rate limit exceeded:', logData);
    } else if (error.code === this.errorCodes.DATABASE_ERROR) {
      logger.error('Database error:', logData);
    } else {
      logger.error('Messaging error:', logData);
    }
  }

  /**
   * Check if error is recoverable
   * @param {Object} error - Error object
   * @returns {boolean} True if error is recoverable
   */
  isRecoverableError(error) {
    const recoverableErrors = [
      this.errorCodes.RATE_LIMIT_EXCEEDED,
      this.errorCodes.SOCKET_ERROR
    ];
    
    return recoverableErrors.includes(error.code);
  }

  /**
   * Get error severity level
   * @param {Object} error - Error object
   * @returns {string} Severity level (low, medium, high, critical)
   */
  getErrorSeverity(error) {
    const severityMap = {
      [this.errorCodes.VALIDATION_ERROR]: 'low',
      [this.errorCodes.CONVERSATION_NOT_FOUND]: 'medium',
      [this.errorCodes.PARTICIPANT_NOT_FOUND]: 'medium',
      [this.errorCodes.MESSAGE_NOT_FOUND]: 'medium',
      [this.errorCodes.UNAUTHORIZED_ACCESS]: 'high',
      [this.errorCodes.DUPLICATE_MESSAGE]: 'low',
      [this.errorCodes.RATE_LIMIT_EXCEEDED]: 'medium',
      [this.errorCodes.DATABASE_ERROR]: 'critical',
      [this.errorCodes.SOCKET_ERROR]: 'medium',
      [this.errorCodes.INTERNAL_ERROR]: 'critical'
    };

    return severityMap[error.code] || 'medium';
  }
}

export default ErrorHandlingService;