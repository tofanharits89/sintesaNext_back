import logger from '../../../config/logger.js';

/**
 * Error handling service for messaging operations (TypeScript port)
 * Provides centralized error handling, validation, and standardized error responses
 * Behavior preserved from errorHandlingService.js
 */
class ErrorHandlingService {
  public errorCodes: Readonly<{
    VALIDATION_ERROR: string;
    CONVERSATION_NOT_FOUND: string;
    PARTICIPANT_NOT_FOUND: string;
    MESSAGE_NOT_FOUND: string;
    UNAUTHORIZED_ACCESS: string;
    DUPLICATE_MESSAGE: string;
    RATE_LIMIT_EXCEEDED: string;
    DATABASE_ERROR: string;
    SOCKET_ERROR: string;
    INTERNAL_ERROR: string;
  }>;

  public errorMessages: Record<string, string>;

  constructor() {
    this.errorCodes = Object.freeze({
      VALIDATION_ERROR: "VALIDATION_ERROR",
      CONVERSATION_NOT_FOUND: "CONVERSATION_NOT_FOUND",
      PARTICIPANT_NOT_FOUND: "PARTICIPANT_NOT_FOUND",
      MESSAGE_NOT_FOUND: "MESSAGE_NOT_FOUND",
      UNAUTHORIZED_ACCESS: "UNAUTHORIZED_ACCESS",
      DUPLICATE_MESSAGE: "DUPLICATE_MESSAGE",
      RATE_LIMIT_EXCEEDED: "RATE_LIMIT_EXCEEDED",
      DATABASE_ERROR: "DATABASE_ERROR",
      SOCKET_ERROR: "SOCKET_ERROR",
      INTERNAL_ERROR: "INTERNAL_ERROR",
    });

    this.errorMessages = {
      [this.errorCodes.VALIDATION_ERROR]: "Invalid input data provided",
      [this.errorCodes.CONVERSATION_NOT_FOUND]: "Conversation not found",
      [this.errorCodes.PARTICIPANT_NOT_FOUND]: "Participant not found in conversation",
      [this.errorCodes.MESSAGE_NOT_FOUND]: "Message not found",
      [this.errorCodes.UNAUTHORIZED_ACCESS]: "Unauthorized access to resource",
      [this.errorCodes.DUPLICATE_MESSAGE]: "Duplicate message detected",
      [this.errorCodes.RATE_LIMIT_EXCEEDED]: "Rate limit exceeded, please try again later",
      [this.errorCodes.DATABASE_ERROR]: "Database operation failed",
      [this.errorCodes.SOCKET_ERROR]: "Socket communication error",
      [this.errorCodes.INTERNAL_ERROR]: "Internal server error",
    } as const as Record<string, string>;
  }

  /**
   * Create a standardized error object
   */
  createError(code: string, message: string | null = null, details: any = {}, originalError: any = null) {
    const error: any = {
      code,
      message: message || this.errorMessages[code] || "Unknown error",
      timestamp: new Date().toISOString(),
      details,
    };

    if (originalError) {
      error.originalMessage = originalError.message;
      error.stack = originalError.stack;
    }

    return error;
  }

  /**
   * Handle and log errors with appropriate severity
   */
  handleError(error: any, context: string = "messaging", metadata: any = {}) {
    const errorId = this.generateErrorId();

    let processedError: any;

    if (error?.code && (this.errorCodes as any)[error.code]) {
      // Already a standardized error
      processedError = { ...error, errorId };
    } else {
      // Convert to standardized error
      processedError = this.createError(
        this.errorCodes.INTERNAL_ERROR,
        error?.message,
        { context, ...metadata },
        error,
      );
      processedError.errorId = errorId;
    }

    // Log error with appropriate severity
    this.logError(processedError, context, metadata);

    return processedError;
  }

  /** Validate message content */
  validateMessageContent(content: any, maxLength: number = 5000) {
    if (!content || typeof content !== "string") {
      return this.createError(this.errorCodes.VALIDATION_ERROR, "Message content is required and must be a string");
    }

    if (content.trim().length === 0) {
      return this.createError(this.errorCodes.VALIDATION_ERROR, "Message content cannot be empty");
    }

    if (content.length > maxLength) {
      return this.createError(
        this.errorCodes.VALIDATION_ERROR,
        `Message content exceeds maximum length of ${maxLength} characters`,
      );
    }

    return null;
  }

  /** Validate conversation ID */
  validateConversationId(conversationId: any) {
    if (!conversationId || typeof conversationId !== "string" || conversationId.trim().length === 0) {
      return this.createError(this.errorCodes.VALIDATION_ERROR, "Valid conversation ID is required");
    }

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(conversationId)) {
      return this.createError(this.errorCodes.VALIDATION_ERROR, "Valid conversation ID format is required");
    }

    return null;
  }

  /** Validate user ID */
  validateUserId(userId: any) {
    if (!userId || typeof userId !== "string" || userId.trim().length === 0) {
      return this.createError(this.errorCodes.VALIDATION_ERROR, "Valid user ID is required");
    }

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(userId)) {
      return this.createError(this.errorCodes.VALIDATION_ERROR, "Valid user ID format is required");
    }

    return null;
  }

  /** Validate message IDs array */
  validateMessageIds(messageIds: any) {
    if (!Array.isArray(messageIds) || messageIds.length === 0) {
      return this.createError(this.errorCodes.VALIDATION_ERROR, "Message IDs must be a non-empty array");
    }

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    for (const id of messageIds) {
      if (!id || typeof id !== "string" || !uuidRegex.test(id)) {
        return this.createError(this.errorCodes.VALIDATION_ERROR, "All message IDs must be valid UUIDs");
      }
    }

    return null;
  }

  /** Handle database errors */
  handleDatabaseError(error: any, operation: string = "database operation") {
    (logger as any).error(`Database error during ${operation}:`, {
      message: error?.message,
      code: (error as any)?.code,
      errno: (error as any)?.errno,
      sqlState: (error as any)?.sqlState,
      sqlMessage: (error as any)?.sqlMessage,
    });

    return this.createError(this.errorCodes.DATABASE_ERROR, `Failed to ${operation}`, { operation }, error);
  }

  /** Handle socket errors */
  handleSocketError(error: any, event: string = "socket operation") {
    (logger as any).error(`Socket error during ${event}:`, { message: error?.message, event });

    return this.createError(this.errorCodes.SOCKET_ERROR, `Socket error during ${event}`, { event }, error);
  }

  /** Send standardized error response via socket callback */
  sendErrorResponse(callback: any, error: any) {
    if (typeof callback === "function") {
      callback({
        success: false,
        error: {
          code: error.code,
          message: error.message,
          timestamp: error.timestamp,
          errorId: error.errorId,
        },
      });
    }
  }

  /** Send standardized success response via socket callback */
  sendSuccessResponse(callback: any, data: any = {}, message: string = "Operation completed successfully") {
    if (typeof callback === "function") {
      callback({ success: true, message, data, timestamp: new Date().toISOString() });
    }
  }

  /** Wrap async operations with error handling */
  wrapAsyncOperation(operation: (...args: any[]) => Promise<any>, context: string) {
    return async (...args: any[]) => {
      try {
        return await operation(...args);
      } catch (error: any) {
        throw this.handleError(error, context);
      }
    };
  }

  /** Generate unique error ID for tracking */
  generateErrorId() {
    return `err_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /** Log error with appropriate severity and context */
  logError(error: any, context: string, metadata: any) {
    const logData: any = {
      errorId: error.errorId,
      code: error.code,
      message: error.message,
      context,
      timestamp: error.timestamp,
      ...metadata,
    };

    if (error.code === this.errorCodes.VALIDATION_ERROR) {
      (logger as any).warn("Validation error:", logData);
    } else if (error.code === this.errorCodes.RATE_LIMIT_EXCEEDED) {
      (logger as any).warn("Rate limit exceeded:", logData);
    } else if (error.code === this.errorCodes.DATABASE_ERROR) {
      (logger as any).error("Database error:", logData);
    } else {
      (logger as any).error("Messaging error:", logData);
    }
  }

  /** Check if error is recoverable */
  isRecoverableError(error: any) {
    const recoverableErrors = [this.errorCodes.RATE_LIMIT_EXCEEDED, this.errorCodes.SOCKET_ERROR];
    return recoverableErrors.includes(error.code);
  }

  /** Get error severity level */
  getErrorSeverity(error: any) {
    const severityMap: Record<string, string> = {
      [this.errorCodes.VALIDATION_ERROR]: "low",
      [this.errorCodes.CONVERSATION_NOT_FOUND]: "medium",
      [this.errorCodes.PARTICIPANT_NOT_FOUND]: "medium",
      [this.errorCodes.MESSAGE_NOT_FOUND]: "medium",
      [this.errorCodes.UNAUTHORIZED_ACCESS]: "high",
      [this.errorCodes.DUPLICATE_MESSAGE]: "low",
      [this.errorCodes.RATE_LIMIT_EXCEEDED]: "medium",
      [this.errorCodes.DATABASE_ERROR]: "critical",
      [this.errorCodes.SOCKET_ERROR]: "medium",
      [this.errorCodes.INTERNAL_ERROR]: "critical",
    };

    return severityMap[error.code] || "medium";
  }
}

export default ErrorHandlingService;
