import logger from '../../../config/logger.js';

/**
 * Error codes enum for messaging operations
 */
export enum ErrorCodes {
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  CONVERSATION_NOT_FOUND = 'CONVERSATION_NOT_FOUND',
  PARTICIPANT_NOT_FOUND = 'PARTICIPANT_NOT_FOUND',
  MESSAGE_NOT_FOUND = 'MESSAGE_NOT_FOUND',
  UNAUTHORIZED_ACCESS = 'UNAUTHORIZED_ACCESS',
  DUPLICATE_MESSAGE = 'DUPLICATE_MESSAGE',
  RATE_LIMIT_EXCEEDED = 'RATE_LIMIT_EXCEEDED',
  DATABASE_ERROR = 'DATABASE_ERROR',
  SOCKET_ERROR = 'SOCKET_ERROR',
  INTERNAL_ERROR = 'INTERNAL_ERROR'
}

/**
 * Error severity levels
 */
export type ErrorSeverity = 'low' | 'medium' | 'high' | 'critical';

/**
 * Standardized error object interface
 */
export interface StandardizedError {
  code: string;
  message: string;
  timestamp: string;
  details: Record<string, any>;
  originalMessage?: string;
  stack?: string;
  errorId?: string;
}

/**
 * Socket response interface
 */
export interface SocketResponse {
  success: boolean;
  message?: string;
  data?: any;
  timestamp?: string;
  error?: {
    code: string;
    message: string;
    timestamp: string;
    errorId?: string;
  };
}

/**
 * Error handling service for messaging operations
 * Provides centralized error handling, validation, and standardized error responses
 */
class ErrorHandlingService {
  private readonly _errorCodes: Record<string, string>;
  private readonly errorMessages: Record<string, string>;

  constructor() {
    this._errorCodes = {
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
      [this._errorCodes.VALIDATION_ERROR]: 'Invalid input data provided',
      [this._errorCodes.CONVERSATION_NOT_FOUND]: 'Conversation not found',
      [this._errorCodes.PARTICIPANT_NOT_FOUND]: 'Participant not found in conversation',
      [this._errorCodes.MESSAGE_NOT_FOUND]: 'Message not found',
      [this._errorCodes.UNAUTHORIZED_ACCESS]: 'Unauthorized access to resource',
      [this._errorCodes.DUPLICATE_MESSAGE]: 'Duplicate message detected',
      [this._errorCodes.RATE_LIMIT_EXCEEDED]: 'Rate limit exceeded, please try again later',
      [this._errorCodes.DATABASE_ERROR]: 'Database operation failed',
      [this._errorCodes.SOCKET_ERROR]: 'Socket communication error',
      [this._errorCodes.INTERNAL_ERROR]: 'Internal server error'
    };
  }

  public get errorCodes(): Readonly<Record<string, string>> {
    return this._errorCodes;
  }

  /**
   * Create a standardized error object
   * @param code - Error code
   * @param message - Custom error message (optional)
   * @param details - Additional error details (optional)
   * @param originalError - Original error object (optional)
   * @returns Standardized error object
   */
  createError(
    code: string,
    message: string | null = null,
    details: Record<string, any> = {},
    originalError: Error | null = null
  ): StandardizedError {
    const error: StandardizedError = {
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
   * @param error - Error object
   * @param context - Context where error occurred
   * @param metadata - Additional metadata for logging
   * @returns Processed error object
   */
  handleError(
    error: Error | StandardizedError,
    context: string = 'messaging',
    metadata: Record<string, any> = {}
  ): StandardizedError {
    const errorId = this.generateErrorId();
    
    let processedError: StandardizedError;
    
    if ('code' in error && this._errorCodes[error.code]) {
      // Already a standardized error
      processedError = { ...error, errorId };
    } else {
      // Convert to standardized error
      processedError = this.createError(
        this._errorCodes.INTERNAL_ERROR,
        error.message,
        { context, ...metadata },
        error as Error
      );
      processedError.errorId = errorId;
    }

    // Log error with appropriate severity
    this.logError(processedError, context, metadata);

    return processedError;
  }

  /**
   * Validate message content
   * @param content - Message content
   * @param maxLength - Maximum allowed length
   * @returns Validation error or null if valid
   */
  validateMessageContent(content: any, maxLength: number = 5000): StandardizedError | null {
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
   * @param conversationId - Conversation ID (UUID)
   * @returns Validation error or null if valid
   */
  validateConversationId(conversationId: any): StandardizedError | null {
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
   * @param userId - User ID (UUID)
   * @returns Validation error or null if valid
   */
  validateUserId(userId: any): StandardizedError | null {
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
   * @param messageIds - Array of message IDs (UUIDs)
   * @returns Validation error or null if valid
   */
  validateMessageIds(messageIds: any): StandardizedError | null {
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
   * @param error - Database error
   * @param operation - Database operation that failed
   * @returns Standardized error object
   */
  handleDatabaseError(error: any, operation: string = 'database operation'): StandardizedError {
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
   * @param error - Socket error
   * @param event - Socket event that failed
   * @returns Standardized error object
   */
  handleSocketError(error: Error, event: string = 'socket operation'): StandardizedError {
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
   * @param callback - Socket callback function
   * @param error - Error object
   */
  sendErrorResponse(callback: Function | undefined, error: StandardizedError): void {
    if (typeof callback === 'function') {
      callback({
        success: false,
        error: {
          code: error.code,
          message: error.message,
          timestamp: error.timestamp,
          errorId: error.errorId
        }
      } as SocketResponse);
    }
  }

  /**
   * Send standardized success response via socket callback
   * @param callback - Socket callback function
   * @param data - Response data
   * @param message - Success message
   */
  sendSuccessResponse(
    callback: Function | undefined,
    data: any = {},
    message: string = 'Operation completed successfully'
  ): void {
    if (typeof callback === 'function') {
      callback({
        success: true,
        message,
        data,
        timestamp: new Date().toISOString()
      } as SocketResponse);
    }
  }

  /**
   * Wrap async operations with error handling
   * @param operation - Async operation to wrap
   * @param context - Context for error logging
   * @returns Wrapped operation
   */
  wrapAsyncOperation<T extends any[], R>(
    operation: (...args: T) => Promise<R>,
    context: string
  ): (...args: T) => Promise<R> {
    return async (...args: T): Promise<R> => {
      try {
        return await operation(...args);
      } catch (error) {
        throw this.handleError(error as Error, context);
      }
    };
  }

  /**
   * Generate unique error ID for tracking
   * @returns Unique error ID
   */
  generateErrorId(): string {
    return `err_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Log error with appropriate severity and context
   * @param error - Error object
   * @param context - Error context
   * @param metadata - Additional metadata
   */
  logError(error: StandardizedError, context: string, metadata: Record<string, any>): void {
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
   * @param error - Error object
   * @returns True if error is recoverable
   */
  isRecoverableError(error: StandardizedError): boolean {
    const recoverableErrors = [
      this.errorCodes.RATE_LIMIT_EXCEEDED,
      this.errorCodes.SOCKET_ERROR
    ];
    
    return recoverableErrors.includes(error.code);
  }

  /**
   * Get error severity level
   * @param error - Error object
   * @returns Severity level (low, medium, high, critical)
   */
  getErrorSeverity(error: StandardizedError): ErrorSeverity {
    const severityMap: Record<string, ErrorSeverity> = {
      [this._errorCodes.VALIDATION_ERROR]: 'low',
      [this._errorCodes.CONVERSATION_NOT_FOUND]: 'medium',
      [this._errorCodes.PARTICIPANT_NOT_FOUND]: 'medium',
      [this._errorCodes.MESSAGE_NOT_FOUND]: 'medium',
      [this._errorCodes.UNAUTHORIZED_ACCESS]: 'high',
      [this._errorCodes.DUPLICATE_MESSAGE]: 'low',
      [this._errorCodes.RATE_LIMIT_EXCEEDED]: 'medium',
      [this._errorCodes.DATABASE_ERROR]: 'critical',
      [this._errorCodes.SOCKET_ERROR]: 'medium',
      [this._errorCodes.INTERNAL_ERROR]: 'critical'
    };

    return severityMap[error.code] || 'medium';
  }
}

export default ErrorHandlingService;