import logger from "../config/logger.js";

type ErrorConfig = { message: string; suggestion: string; recoverable: boolean; retryable: boolean };

export const ERROR_MESSAGES: Record<string, ErrorConfig> = {
  VALIDATION_ERROR: { message: "Please check your input and try again", suggestion: "Make sure all required fields are filled correctly", recoverable: true, retryable: false },
  MISSING_REQUIRED_FIELD: { message: "Some required information is missing", suggestion: "Please fill in all required fields and try again", recoverable: true, retryable: false },
  INVALID_INPUT: { message: "The information provided is not valid", suggestion: "Please check your input format and try again", recoverable: true, retryable: false },
  AUTHENTICATION_FAILED: { message: "Authentication failed", suggestion: "Please log in again to continue", recoverable: true, retryable: false },
  TOKEN_EXPIRED: { message: "Your session has expired", suggestion: "Please log in again to continue", recoverable: true, retryable: false },
  PERMISSION_DENIED: { message: "You don't have permission to perform this action", suggestion: "Contact an administrator if you believe this is an error", recoverable: false, retryable: false },
  NETWORK_ERROR: { message: "Network connection issue", suggestion: "Please check your internet connection and try again", recoverable: true, retryable: true },
  CONNECTION_TIMEOUT: { message: "Connection timed out", suggestion: "The server is taking too long to respond. Please try again", recoverable: true, retryable: true },
  SERVER_UNAVAILABLE: { message: "Service temporarily unavailable", suggestion: "Please try again in a few moments", recoverable: true, retryable: true },
  DATABASE_ERROR: { message: "A database error occurred", suggestion: "Please try again. If the problem persists, contact support", recoverable: true, retryable: true },
  RECORD_NOT_FOUND: { message: "The requested item was not found", suggestion: "The item may have been deleted or moved", recoverable: false, retryable: false },
  DUPLICATE_ENTRY: { message: "This item already exists", suggestion: "Please use a different name or identifier", recoverable: true, retryable: false },
  MESSAGE_NOT_FOUND: { message: "Message not found", suggestion: "The message may have been deleted", recoverable: false, retryable: false },
  CONVERSATION_NOT_FOUND: { message: "Conversation not found", suggestion: "The conversation may have been deleted or you may not have access", recoverable: false, retryable: false },
  MESSAGE_SEND_FAILED: { message: "Failed to send message", suggestion: "Please check your connection and try again", recoverable: true, retryable: true },
  RECIPIENT_NOT_FOUND: { message: "Recipient not found", suggestion: "Please check the recipient's username or ID", recoverable: true, retryable: false },
  FILE_TOO_LARGE: { message: "File is too large", suggestion: "Please choose a smaller file (max 10MB)", recoverable: true, retryable: false },
  INVALID_FILE_TYPE: { message: "File type not supported", suggestion: "Please choose a supported file format", recoverable: true, retryable: false },
  RATE_LIMIT_EXCEEDED: { message: "Too many requests", suggestion: "Please wait a moment before trying again", recoverable: true, retryable: true },
  INTERNAL_SERVER_ERROR: { message: "An unexpected error occurred", suggestion: "Please try again. If the problem persists, contact support", recoverable: true, retryable: true },
  UNKNOWN_ERROR: { message: "Something went wrong", suggestion: "Please try again or contact support if the problem continues", recoverable: true, retryable: true },
};

export function createUserFriendlyError(errorType: string, customMessage: string | null = null, context: Record<string, any> = {}) {
  const errorConfig = ERROR_MESSAGES[errorType] || ERROR_MESSAGES.UNKNOWN_ERROR;
  const error = { success: false, error: { type: errorType, message: customMessage || errorConfig.message, suggestion: errorConfig.suggestion, recoverable: errorConfig.recoverable, retryable: errorConfig.retryable, timestamp: new Date().toISOString(), ...context } };
  logger.warn(`User-friendly error: ${errorType}`, { message: error.error.message, context, recoverable: errorConfig.recoverable, retryable: errorConfig.retryable });
  return error;
}

export function createUserFriendlySuccess(data: any, message = "Operation completed successfully") {
  return { success: true, message, data, timestamp: new Date().toISOString() };
}

export async function retryOperation<T = any>(operation: () => Promise<T> | T, options: any = {}): Promise<T> {
  const { maxRetries = 3, baseDelay = 1000, maxDelay = 10000, backoffFactor = 2, retryCondition = (_e: any) => true } = options;
  let lastError: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try { return await operation(); } catch (error: any) {
      lastError = error;
      if (attempt === maxRetries || !retryCondition(error)) break;
      const delay = Math.min(baseDelay * Math.pow(backoffFactor, attempt), maxDelay);
      logger.info(`Retrying operation in ${delay}ms (attempt ${attempt + 1}/${maxRetries})`, { error: error?.message, attempt: attempt + 1, maxRetries, delay });
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

export function isRetryableError(error: any): boolean {
  if (error?.type && ERROR_MESSAGES[error.type]) return ERROR_MESSAGES[error.type].retryable;
  const retryablePatterns = [/network/i, /timeout/i, /connection/i, /unavailable/i, /temporary/i, /rate.?limit/i];
  const errorMessage = error?.message || error?.toString() || "";
  return retryablePatterns.some((pattern) => pattern.test(errorMessage));
}

export function getUserFriendlyErrorMessage(error: any) {
  if (error?.error?.type && ERROR_MESSAGES[error.error.type]) return error;
  if (error?.type && ERROR_MESSAGES[error.type]) return createUserFriendlyError(error.type, error.message);
  const errorMessage = error?.message || error?.toString() || "Unknown error";
  if (/network|connection|fetch/i.test(errorMessage)) return createUserFriendlyError("NETWORK_ERROR");
  if (/timeout/i.test(errorMessage)) return createUserFriendlyError("CONNECTION_TIMEOUT");
  if (/auth|token|unauthorized|forbidden/i.test(errorMessage)) return createUserFriendlyError("AUTHENTICATION_FAILED");
  if (/validation|invalid|required/i.test(errorMessage)) return createUserFriendlyError("VALIDATION_ERROR");
  if (/database|sql|query/i.test(errorMessage)) return createUserFriendlyError("DATABASE_ERROR");
  return createUserFriendlyError("UNKNOWN_ERROR", errorMessage);
}

export { ERROR_MESSAGES as _ERROR_MESSAGES_ALIAS }; // keep tree-shaking behavior stable if used elsewhere

