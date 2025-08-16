/**
 * Enhanced error handling utilities for user-friendly messaging
 * Provides consistent error messages, recovery suggestions, and retry mechanisms
 */

import logger from '../config/logger.js';

// Error types and their user-friendly messages
const ERROR_MESSAGES = {
  // Validation errors
  VALIDATION_ERROR: {
    message: 'Please check your input and try again',
    suggestion: 'Make sure all required fields are filled correctly',
    recoverable: true,
    retryable: false
  },
  MISSING_REQUIRED_FIELD: {
    message: 'Some required information is missing',
    suggestion: 'Please fill in all required fields and try again',
    recoverable: true,
    retryable: false
  },
  INVALID_INPUT: {
    message: 'The information provided is not valid',
    suggestion: 'Please check your input format and try again',
    recoverable: true,
    retryable: false
  },
  
  // Authentication errors
  AUTHENTICATION_FAILED: {
    message: 'Authentication failed',
    suggestion: 'Please log in again to continue',
    recoverable: true,
    retryable: false
  },
  TOKEN_EXPIRED: {
    message: 'Your session has expired',
    suggestion: 'Please log in again to continue',
    recoverable: true,
    retryable: false
  },
  PERMISSION_DENIED: {
    message: 'You don\'t have permission to perform this action',
    suggestion: 'Contact an administrator if you believe this is an error',
    recoverable: false,
    retryable: false
  },
  
  // Network and connection errors
  NETWORK_ERROR: {
    message: 'Network connection issue',
    suggestion: 'Please check your internet connection and try again',
    recoverable: true,
    retryable: true
  },
  CONNECTION_TIMEOUT: {
    message: 'Connection timed out',
    suggestion: 'The server is taking too long to respond. Please try again',
    recoverable: true,
    retryable: true
  },
  SERVER_UNAVAILABLE: {
    message: 'Service temporarily unavailable',
    suggestion: 'Please try again in a few moments',
    recoverable: true,
    retryable: true
  },
  
  // Database errors
  DATABASE_ERROR: {
    message: 'A database error occurred',
    suggestion: 'Please try again. If the problem persists, contact support',
    recoverable: true,
    retryable: true
  },
  RECORD_NOT_FOUND: {
    message: 'The requested item was not found',
    suggestion: 'The item may have been deleted or moved',
    recoverable: false,
    retryable: false
  },
  DUPLICATE_ENTRY: {
    message: 'This item already exists',
    suggestion: 'Please use a different name or identifier',
    recoverable: true,
    retryable: false
  },
  
  // Messaging specific errors
  MESSAGE_NOT_FOUND: {
    message: 'Message not found',
    suggestion: 'The message may have been deleted',
    recoverable: false,
    retryable: false
  },
  CONVERSATION_NOT_FOUND: {
    message: 'Conversation not found',
    suggestion: 'The conversation may have been deleted or you may not have access',
    recoverable: false,
    retryable: false
  },
  MESSAGE_SEND_FAILED: {
    message: 'Failed to send message',
    suggestion: 'Please check your connection and try again',
    recoverable: true,
    retryable: true
  },
  RECIPIENT_NOT_FOUND: {
    message: 'Recipient not found',
    suggestion: 'Please check the recipient\'s username or ID',
    recoverable: true,
    retryable: false
  },
  
  // File upload errors
  FILE_TOO_LARGE: {
    message: 'File is too large',
    suggestion: 'Please choose a smaller file (max 10MB)',
    recoverable: true,
    retryable: false
  },
  INVALID_FILE_TYPE: {
    message: 'File type not supported',
    suggestion: 'Please choose a supported file format',
    recoverable: true,
    retryable: false
  },
  
  // Rate limiting
  RATE_LIMIT_EXCEEDED: {
    message: 'Too many requests',
    suggestion: 'Please wait a moment before trying again',
    recoverable: true,
    retryable: true
  },
  
  // Generic errors
  INTERNAL_SERVER_ERROR: {
    message: 'An unexpected error occurred',
    suggestion: 'Please try again. If the problem persists, contact support',
    recoverable: true,
    retryable: true
  },
  UNKNOWN_ERROR: {
    message: 'Something went wrong',
    suggestion: 'Please try again or contact support if the problem continues',
    recoverable: true,
    retryable: true
  }
};

/**
 * Create a user-friendly error response
 * @param {string} errorType - The error type from ERROR_MESSAGES
 * @param {string} [customMessage] - Custom error message to override default
 * @param {Object} [context] - Additional context for the error
 * @returns {Object} Formatted error response
 */
function createUserFriendlyError(errorType, customMessage = null, context = {}) {
  const errorConfig = ERROR_MESSAGES[errorType] || ERROR_MESSAGES.UNKNOWN_ERROR;
  
  const error = {
    success: false,
    error: {
      type: errorType,
      message: customMessage || errorConfig.message,
      suggestion: errorConfig.suggestion,
      recoverable: errorConfig.recoverable,
      retryable: errorConfig.retryable,
      timestamp: new Date().toISOString(),
      ...context
    }
  };
  
  // Log the error for debugging
  logger.warn(`User-friendly error: ${errorType}`, {
    message: error.error.message,
    context,
    recoverable: errorConfig.recoverable,
    retryable: errorConfig.retryable
  });
  
  return error;
}

/**
 * Create a success response with consistent format
 * @param {*} data - The response data
 * @param {string} [message] - Success message
 * @returns {Object} Formatted success response
 */
function createUserFriendlySuccess(data, message = 'Operation completed successfully') {
  return {
    success: true,
    message,
    data,
    timestamp: new Date().toISOString()
  };
}

/**
 * Retry mechanism for operations
 * @param {Function} operation - The operation to retry
 * @param {Object} options - Retry options
 * @returns {Promise} The operation result
 */
async function retryOperation(operation, options = {}) {
  const {
    maxRetries = 3,
    baseDelay = 1000,
    maxDelay = 10000,
    backoffFactor = 2,
    retryCondition = (error) => true
  } = options;
  
  let lastError;
  
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      
      // Don't retry if this is the last attempt or if retry condition fails
      if (attempt === maxRetries || !retryCondition(error)) {
        break;
      }
      
      // Calculate delay with exponential backoff
      const delay = Math.min(
        baseDelay * Math.pow(backoffFactor, attempt),
        maxDelay
      );
      
      logger.info(`Retrying operation in ${delay}ms (attempt ${attempt + 1}/${maxRetries})`, {
        error: error.message,
        attempt: attempt + 1,
        maxRetries,
        delay
      });
      
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  
  throw lastError;
}

/**
 * Check if an error is retryable based on its type
 * @param {Error|Object} error - The error to check
 * @returns {boolean} Whether the error is retryable
 */
function isRetryableError(error) {
  if (error?.type && ERROR_MESSAGES[error.type]) {
    return ERROR_MESSAGES[error.type].retryable;
  }
  
  // Check common retryable error patterns
  const retryablePatterns = [
    /network/i,
    /timeout/i,
    /connection/i,
    /unavailable/i,
    /temporary/i,
    /rate.?limit/i
  ];
  
  const errorMessage = error?.message || error?.toString() || '';
  return retryablePatterns.some(pattern => pattern.test(errorMessage));
}

/**
 * Get user-friendly error message from any error
 * @param {Error|Object|string} error - The error to process
 * @returns {Object} User-friendly error object
 */
function getUserFriendlyErrorMessage(error) {
  // If it's already a formatted error response
  if (error?.error?.type && ERROR_MESSAGES[error.error.type]) {
    return error;
  }
  
  // If it's an error object with a type
  if (error?.type && ERROR_MESSAGES[error.type]) {
    return createUserFriendlyError(error.type, error.message);
  }
  
  // Try to match error message patterns
  const errorMessage = error?.message || error?.toString() || 'Unknown error';
  
  // Network-related errors
  if (/network|connection|fetch/i.test(errorMessage)) {
    return createUserFriendlyError('NETWORK_ERROR');
  }
  
  // Timeout errors
  if (/timeout/i.test(errorMessage)) {
    return createUserFriendlyError('CONNECTION_TIMEOUT');
  }
  
  // Authentication errors
  if (/auth|token|unauthorized|forbidden/i.test(errorMessage)) {
    return createUserFriendlyError('AUTHENTICATION_FAILED');
  }
  
  // Validation errors
  if (/validation|invalid|required/i.test(errorMessage)) {
    return createUserFriendlyError('VALIDATION_ERROR');
  }
  
  // Database errors
  if (/database|sql|query/i.test(errorMessage)) {
    return createUserFriendlyError('DATABASE_ERROR');
  }
  
  // Default to unknown error
  return createUserFriendlyError('UNKNOWN_ERROR', errorMessage);
}

export {
  ERROR_MESSAGES,
  createUserFriendlyError,
  createUserFriendlySuccess,
  retryOperation,
  isRetryableError,
  getUserFriendlyErrorMessage
};