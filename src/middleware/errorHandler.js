import { createErrorResponse } from '../utils/responseUtils.js';
import { createUserFriendlyError } from '../utils/errorHandling.js';
import { 
  StandardError, 
  createStandardError, 
  logError,
  ValidationError,
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
  ConflictError,
  RateLimitError,
  DatabaseError,
  ExternalServiceError,
  BusinessLogicError,
  FileUploadError,
  CSRFError
} from '../utils/standardErrors.js';
import logger from '../config/logger.js';

/**
 * Centralized error handling middleware
 * Converts all errors to standardized format using existing utilities
 */
export function errorHandler(err, req, res, next) {
  // Convert to StandardError if not already
  let standardError = err instanceof StandardError ? err : createStandardError(err);
  
  // Set request ID if not present
  if (!standardError.requestId && req.id) {
    standardError.requestId = req.id;
  }

  // Log the error
  logError(standardError, req);

  // Get user-friendly error message using existing utility
  const userFriendlyError = createUserFriendlyError(standardError.type, standardError.message, {
    field: standardError.field,
    details: standardError.details
  });

  // Create standardized response using existing responseUtils
  const errorResponse = createErrorResponse(
    userFriendlyError.message,
    standardError.code,
    {
      type: standardError.type,
      ...(standardError.field && { field: standardError.field }),
      ...(process.env.NODE_ENV !== 'production' && standardError.details && { details: standardError.details }),
      ...(process.env.NODE_ENV !== 'production' && { stack: standardError.stack })
    },
    standardError.requestId
  );

  // Add path and timestamp to response
  errorResponse.path = req.originalUrl || req.path;
  errorResponse.timestamp = standardError.timestamp;

  // Set appropriate status code
  const statusCode = standardError.statusCode || 500;
  
  // Send response
  res.status(statusCode).json(errorResponse);
}

/**
 * Async error wrapper for route handlers
 * Catches async errors and passes them to error middleware
 */
export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * Validation error handler for express-validator
 * Converts validation errors to standardized format
 */
export function handleValidationErrors(req, res, next) {
  const { validationResult } = require('express-validator');
  const errors = validationResult(req);
  
  if (!errors.isEmpty()) {
    const validationError = ValidationError.fromExpressValidator(errors.array());
    return next(validationError);
  }
  
  next();
}

/**
 * 404 Not Found handler
 * Creates standardized 404 response
 */
export function notFoundHandler(req, res, next) {
  const notFoundError = new NotFoundError(
    `Route ${req.method} ${req.originalUrl} not found`,
    { method: req.method, path: req.originalUrl }
  );
  next(notFoundError);
}

/**
 * CSRF error handler
 * Handles CSRF token validation errors
 */
export function csrfErrorHandler(err, req, res, next) {
  if (err.code === 'EBADCSRFTOKEN') {
    const csrfError = new CSRFError('Invalid CSRF token. Please refresh the page and try again.');
    return next(csrfError);
  }
  next(err);
}

/**
 * Rate limit error handler
 * Handles rate limiting errors
 */
export function rateLimitErrorHandler(err, req, res, next) {
  if (err.status === 429 || err.statusCode === 429) {
    const rateLimitError = new RateLimitError(
      'Too many requests. Please try again later.',
      {
        retryAfter: err.retryAfter || 900, // 15 minutes default
        limit: err.limit,
        remaining: err.remaining
      }
    );
    return next(rateLimitError);
  }
  next(err);
}

/**
 * Database error handler
 * Handles database-specific errors
 */
export function databaseErrorHandler(err, req, res, next) {
  if (err.name && err.name.startsWith('Sequelize')) {
    const dbError = DatabaseError.fromSequelizeError(err);
    return next(dbError);
  }
  next(err);
}

/**
 * JWT error handler
 * Handles JWT authentication errors
 */
export function jwtErrorHandler(err, req, res, next) {
  if (err.name === 'JsonWebTokenError') {
    const authError = new AuthenticationError(
      'Invalid authentication token',
      { reason: 'malformed_token' }
    );
    return next(authError);
  }
  
  if (err.name === 'TokenExpiredError') {
    const authError = new AuthenticationError(
      'Authentication token has expired',
      { reason: 'expired_token', expiredAt: err.expiredAt }
    );
    return next(authError);
  }
  
  next(err);
}

/**
 * File upload error handler
 * Handles multer and file upload errors
 */
export function fileUploadErrorHandler(err, req, res, next) {
  if (err.code === 'LIMIT_FILE_SIZE') {
    const uploadError = new FileUploadError(
      'File size exceeds the maximum allowed limit',
      { maxSize: err.limit, field: err.field }
    );
    return next(uploadError);
  }
  
  if (err.code === 'LIMIT_FILE_COUNT') {
    const uploadError = new FileUploadError(
      'Too many files uploaded',
      { maxCount: err.limit, field: err.field }
    );
    return next(uploadError);
  }
  
  if (err.code === 'LIMIT_UNEXPECTED_FILE') {
    const uploadError = new FileUploadError(
      'Unexpected file field',
      { field: err.field }
    );
    return next(uploadError);
  }
  
  next(err);
}

/**
 * Helper function to create error response for controllers
 * Maintains backward compatibility while using new standardized format
 */
export function createControllerError(type, message, statusCode = 500, details = null, field = null) {
  const ErrorClass = getErrorClassByType(type);
  return new ErrorClass(message, details, field);
}

/**
 * Get appropriate error class by type
 */
function getErrorClassByType(type) {
  const errorMap = {
    'validation': ValidationError,
    'authentication': AuthenticationError,
    'authorization': AuthorizationError,
    'not_found': NotFoundError,
    'conflict': ConflictError,
    'rate_limit': RateLimitError,
    'database': DatabaseError,
    'external_service': ExternalServiceError,
    'business_logic': BusinessLogicError,
    'file_upload': FileUploadError,
    'csrf': CSRFError
  };
  
  return errorMap[type] || StandardError;
}

/**
 * Express middleware to add request ID for tracking
 */
export function addRequestId(req, res, next) {
  const { v4: uuidv4 } = require('uuid');
  req.id = req.headers['x-request-id'] || uuidv4();
  res.setHeader('X-Request-ID', req.id);
  next();
}

export default errorHandler;