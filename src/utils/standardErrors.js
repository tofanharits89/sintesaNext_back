import { v4 as uuidv4 } from 'uuid';
import logger from '../config/logger.js';

/**
 * Base error class for all standardized errors
 */
export class StandardError extends Error {
  constructor(message, code, type, statusCode = 500, details = null, field = null) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.type = type;
    this.statusCode = statusCode;
    this.details = details;
    this.field = field;
    this.timestamp = new Date().toISOString();
    this.requestId = uuidv4();
    
    // Capture stack trace
    Error.captureStackTrace(this, this.constructor);
  }

  /**
   * Convert error to standardized response format
   */
  toResponse(path = null, includeStack = false) {
    const response = {
      success: false,
      message: this.message,
      error: {
        code: this.code,
        type: this.type,
        ...(this.details && { details: this.details }),
        ...(this.field && { field: this.field })
      },
      timestamp: this.timestamp,
      ...(path && { path }),
      requestId: this.requestId
    };

    if (includeStack && process.env.NODE_ENV !== 'production') {
      response.error.stack = this.stack;
    }

    return response;
  }
}

/**
 * Validation Error - for input validation failures
 */
export class ValidationError extends StandardError {
  constructor(message, field = null, details = null) {
    super(
      message,
      'VALIDATION_ERROR',
      'validation',
      400,
      details,
      field
    );
  }

  static fromExpressValidator(errors) {
    const firstError = errors[0];
    return new ValidationError(
      firstError.msg,
      firstError.path || firstError.param,
      { validationErrors: errors }
    );
  }
}

/**
 * Authentication Error - for auth failures
 */
export class AuthenticationError extends StandardError {
  constructor(message = 'Authentication failed', details = null) {
    super(
      message,
      'AUTHENTICATION_ERROR',
      'authentication',
      401,
      details
    );
  }
}

/**
 * Authorization Error - for permission failures
 */
export class AuthorizationError extends StandardError {
  constructor(message = 'Access denied', details = null) {
    super(
      message,
      'AUTHORIZATION_ERROR',
      'authorization',
      403,
      details
    );
  }
}

/**
 * Not Found Error - for resource not found
 */
export class NotFoundError extends StandardError {
  constructor(message = 'Resource not found', resource = null) {
    super(
      message,
      'NOT_FOUND_ERROR',
      'not_found',
      404,
      resource ? { resource } : null
    );
  }
}

/**
 * Conflict Error - for resource conflicts
 */
export class ConflictError extends StandardError {
  constructor(message = 'Resource conflict', details = null) {
    super(
      message,
      'CONFLICT_ERROR',
      'conflict',
      409,
      details
    );
  }
}

/**
 * Rate Limit Error - for rate limiting
 */
export class RateLimitError extends StandardError {
  constructor(message = 'Too many requests', details = null) {
    super(
      message,
      'RATE_LIMIT_ERROR',
      'rate_limit',
      429,
      details
    );
  }
}

/**
 * Database Error - for database-related errors
 */
export class DatabaseError extends StandardError {
  constructor(message = 'Database operation failed', details = null) {
    super(
      message,
      'DATABASE_ERROR',
      'database',
      500,
      details
    );
  }

  static fromSequelizeError(error) {
    let message = 'Database operation failed';
    let details = null;

    // Handle specific Sequelize errors
    switch (error.name) {
      case 'SequelizeValidationError':
        message = 'Database validation failed';
        details = { validationErrors: error.errors };
        break;
      case 'SequelizeUniqueConstraintError':
        message = 'Duplicate entry found';
        details = { fields: error.fields };
        break;
      case 'SequelizeForeignKeyConstraintError':
        message = 'Foreign key constraint violation';
        details = { table: error.table, fields: error.fields };
        break;
      case 'SequelizeConnectionError':
        message = 'Database connection failed';
        break;
      default:
        details = { originalError: error.message };
    }

    return new DatabaseError(message, details);
  }
}

/**
 * External Service Error - for third-party service failures
 */
export class ExternalServiceError extends StandardError {
  constructor(message = 'External service error', service = null, details = null) {
    super(
      message,
      'EXTERNAL_SERVICE_ERROR',
      'external_service',
      502,
      { service, ...details }
    );
  }
}

/**
 * Business Logic Error - for business rule violations
 */
export class BusinessLogicError extends StandardError {
  constructor(message, details = null) {
    super(
      message,
      'BUSINESS_LOGIC_ERROR',
      'business_logic',
      400,
      details
    );
  }
}

/**
 * File Upload Error - for file upload issues
 */
export class FileUploadError extends StandardError {
  constructor(message = 'File upload failed', details = null) {
    super(
      message,
      'FILE_UPLOAD_ERROR',
      'file_upload',
      400,
      details
    );
  }
}

/**
 * CSRF Error - for CSRF token issues
 */
export class CSRFError extends StandardError {
  constructor(message = 'Invalid CSRF token') {
    super(
      message,
      'CSRF_ERROR',
      'csrf',
      403
    );
  }
}

/**
 * Helper function to create standardized error from any error
 */
export function createStandardError(error, defaultMessage = 'An error occurred') {
  // If it's already a StandardError, return as is
  if (error instanceof StandardError) {
    return error;
  }

  // Handle Sequelize errors
  if (error.name && error.name.startsWith('Sequelize')) {
    return DatabaseError.fromSequelizeError(error);
  }

  // Handle JWT errors
  if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
    return new AuthenticationError('Invalid or expired token', { originalError: error.message });
  }

  // Handle validation errors from express-validator
  if (error.array && typeof error.array === 'function') {
    return ValidationError.fromExpressValidator(error.array());
  }

  // Handle CSRF errors
  if (error.code === 'EBADCSRFTOKEN') {
    return new CSRFError();
  }

  // Default to generic StandardError
  return new StandardError(
    error.message || defaultMessage,
    'INTERNAL_ERROR',
    'internal',
    error.status || error.statusCode || 500,
    process.env.NODE_ENV !== 'production' ? { originalError: error.message, stack: error.stack } : null
  );
}

/**
 * Log error with appropriate level based on error type
 */
export function logError(error, req = null) {
  const logData = {
    error: error.message,
    code: error.code,
    type: error.type,
    requestId: error.requestId,
    ...(req && {
      method: req.method,
      path: req.path,
      userAgent: req.headers['user-agent'],
      ip: req.ip
    })
  };

  // Log level based on error type
  if (error.statusCode >= 500) {
    logger.error('Server Error:', logData);
  } else if (error.statusCode >= 400) {
    logger.warn('Client Error:', logData);
  } else {
    logger.info('Error:', logData);
  }

  // Log stack trace for server errors in development
  if (error.statusCode >= 500 && process.env.NODE_ENV !== 'production') {
    logger.error('Stack trace:', error.stack);
  }
}