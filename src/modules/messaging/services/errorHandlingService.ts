import logger from "../../../config/logger.js";

export enum ErrorCodes {
  VALIDATION_ERROR = "VALIDATION_ERROR",
  CONVERSATION_NOT_FOUND = "CONVERSATION_NOT_FOUND",
  PARTICIPANT_NOT_FOUND = "PARTICIPANT_NOT_FOUND",
  MESSAGE_NOT_FOUND = "MESSAGE_NOT_FOUND",
  UNAUTHORIZED_ACCESS = "UNAUTHORIZED_ACCESS",
  DUPLICATE_MESSAGE = "DUPLICATE_MESSAGE",
  RATE_LIMIT_EXCEEDED = "RATE_LIMIT_EXCEEDED",
  DATABASE_ERROR = "DATABASE_ERROR",
  SOCKET_ERROR = "SOCKET_ERROR",
  INTERNAL_ERROR = "INTERNAL_ERROR",
}

export interface StandardizedError {
  code: ErrorCodes | string;
  message: string;
  timestamp: string;
  details?: Record<string, unknown>;
  originalMessage?: string;
  stack?: string;
  errorId?: string;
}

type ValidationResult = StandardizedError | null;

type SocketCallback = ((payload: any) => void) | undefined;

type Severity = "low" | "medium" | "high" | "critical";

class ErrorHandlingService {
  private readonly errorMessages: Record<ErrorCodes, string>;

  private readonly recoverableErrors: ErrorCodes[] = [
    ErrorCodes.RATE_LIMIT_EXCEEDED,
    ErrorCodes.SOCKET_ERROR,
  ];

  constructor() {
    this.errorMessages = {
      [ErrorCodes.VALIDATION_ERROR]: "Invalid input data provided",
      [ErrorCodes.CONVERSATION_NOT_FOUND]: "Conversation not found",
      [ErrorCodes.PARTICIPANT_NOT_FOUND]: "Participant not found in conversation",
      [ErrorCodes.MESSAGE_NOT_FOUND]: "Message not found",
      [ErrorCodes.UNAUTHORIZED_ACCESS]: "Unauthorized access to resource",
      [ErrorCodes.DUPLICATE_MESSAGE]: "Duplicate message detected",
      [ErrorCodes.RATE_LIMIT_EXCEEDED]: "Rate limit exceeded, please try again later",
      [ErrorCodes.DATABASE_ERROR]: "Database operation failed",
      [ErrorCodes.SOCKET_ERROR]: "Socket communication error",
      [ErrorCodes.INTERNAL_ERROR]: "Internal server error",
    };
  }

  get errorCodes() {
    return ErrorCodes;
  }

  createError(
    code: ErrorCodes,
    message: string | null = null,
    details: Record<string, unknown> = {},
    originalError: any = null,
  ): StandardizedError {
    const error: StandardizedError = {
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

  handleError(error: any, context = "messaging", metadata: Record<string, unknown> = {}): StandardizedError {
    const errorId = this.generateErrorId();

    let processedError: StandardizedError;
    if (error && typeof error === "object" && "code" in error && this.isKnownCode((error as any).code)) {
      processedError = { ...(error as StandardizedError), errorId };
    } else {
      processedError = this.createError(
        ErrorCodes.INTERNAL_ERROR,
        (error && error.message) || undefined,
        { context, ...metadata },
        error,
      );
      processedError.errorId = errorId;
    }

    this.logError(processedError, context, metadata);
    return processedError;
  }

  validateMessageContent(content: string, maxLength = 5000): ValidationResult {
    if (!content || typeof content !== "string") {
      return this.createError(
        ErrorCodes.VALIDATION_ERROR,
        "Message content is required and must be a string",
      );
    }

    if (content.trim().length === 0) {
      return this.createError(ErrorCodes.VALIDATION_ERROR, "Message content cannot be empty");
    }

    if (content.length > maxLength) {
      return this.createError(
        ErrorCodes.VALIDATION_ERROR,
        `Message content exceeds maximum length of ${maxLength} characters`,
      );
    }

    return null;
  }

  validateConversationId(conversationId: string): ValidationResult {
    if (!conversationId || typeof conversationId !== "string" || conversationId.trim().length === 0) {
      return this.createError(ErrorCodes.VALIDATION_ERROR, "Valid conversation ID is required");
    }

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(conversationId)) {
      return this.createError(ErrorCodes.VALIDATION_ERROR, "Valid conversation ID format is required");
    }

    return null;
  }

  validateUserId(userId: string): ValidationResult {
    if (!userId || typeof userId !== "string" || userId.trim().length === 0) {
      return this.createError(ErrorCodes.VALIDATION_ERROR, "Valid user ID is required");
    }

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(userId)) {
      return this.createError(ErrorCodes.VALIDATION_ERROR, "Valid user ID format is required");
    }

    return null;
  }

  validateMessageIds(messageIds: string[]): ValidationResult {
    if (!Array.isArray(messageIds) || messageIds.length === 0) {
      return this.createError(ErrorCodes.VALIDATION_ERROR, "Message IDs must be a non-empty array");
    }

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    for (const id of messageIds) {
      if (!id || typeof id !== "string" || !uuidRegex.test(id)) {
        return this.createError(ErrorCodes.VALIDATION_ERROR, "All message IDs must be valid UUIDs");
      }
    }

    return null;
  }

  handleDatabaseError(error: any, operation = "database operation"): StandardizedError {
    logger.error(`Database error during ${operation}:`, {
      message: error?.message,
      code: error?.code,
      errno: error?.errno,
      sqlState: error?.sqlState,
      sqlMessage: error?.sqlMessage,
    });

    return this.createError(
      ErrorCodes.DATABASE_ERROR,
      `Failed to ${operation}`,
      { operation },
      error,
    );
  }

  handleSocketError(error: any, event = "socket operation"): StandardizedError {
    logger.error(`Socket error during ${event}:`, {
      message: error?.message,
      event,
    });

    return this.createError(
      ErrorCodes.SOCKET_ERROR,
      `Socket error during ${event}`,
      { event },
      error,
    );
  }

  sendErrorResponse(callback: SocketCallback, error: StandardizedError): void {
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

  sendSuccessResponse(
    callback: SocketCallback,
    data: Record<string, unknown> = {},
    message = "Operation completed successfully",
  ): void {
    if (typeof callback === "function") {
      callback({
        success: true,
        message,
        data,
        timestamp: new Date().toISOString(),
      });
    }
  }

  wrapAsyncOperation<T extends any[], R>(operation: (...args: T) => Promise<R>, context: string) {
    return async (...args: T): Promise<R> => {
      try {
        return await operation(...args);
      } catch (error) {
        throw this.handleError(error, context);
      }
    };
  }

  generateErrorId(): string {
    return `err_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
  }

  logError(error: StandardizedError, context: string, metadata: Record<string, unknown>): void {
    const logData = {
      errorId: error.errorId,
      code: error.code,
      message: error.message,
      context,
      timestamp: error.timestamp,
      ...metadata,
    };

    if (error.code === ErrorCodes.VALIDATION_ERROR) {
      logger.warn("Validation error:", logData);
    } else if (error.code === ErrorCodes.RATE_LIMIT_EXCEEDED) {
      logger.warn("Rate limit exceeded:", logData);
    } else if (error.code === ErrorCodes.DATABASE_ERROR) {
      logger.error("Database error:", logData);
    } else {
      logger.error("Messaging error:", logData);
    }
  }

  isRecoverableError(error: StandardizedError): boolean {
    return this.recoverableErrors.includes(error.code as ErrorCodes);
  }

  getErrorSeverity(error: StandardizedError): Severity {
    const severityMap: Record<ErrorCodes, Severity> = {
      [ErrorCodes.VALIDATION_ERROR]: "low",
      [ErrorCodes.CONVERSATION_NOT_FOUND]: "medium",
      [ErrorCodes.PARTICIPANT_NOT_FOUND]: "medium",
      [ErrorCodes.MESSAGE_NOT_FOUND]: "medium",
      [ErrorCodes.UNAUTHORIZED_ACCESS]: "high",
      [ErrorCodes.DUPLICATE_MESSAGE]: "low",
      [ErrorCodes.RATE_LIMIT_EXCEEDED]: "medium",
      [ErrorCodes.DATABASE_ERROR]: "critical",
      [ErrorCodes.SOCKET_ERROR]: "medium",
      [ErrorCodes.INTERNAL_ERROR]: "critical",
    };

    return severityMap[(error.code as ErrorCodes)] || "medium";
  }

  private isKnownCode(code: unknown): code is ErrorCodes {
    return typeof code === "string" && Object.values(ErrorCodes).includes(code as ErrorCodes);
  }
}

export default ErrorHandlingService;
