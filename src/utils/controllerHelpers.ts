import { Request, Response, NextFunction } from 'express';
import logger from '../config/logger.js';
import {
  ValidationError,
  AuthenticationError,
  NotFoundError,
  DatabaseError,
  AuthorizationError,
  ConflictError,
  RateLimitError,
  ExternalServiceError,
  BusinessLogicError,
  FileUploadError,
  CSRFError,
} from './standardErrors.js';

// Type definitions for error handling
interface ErrorResponse {
  success: false;
  message: string;
  error?: {
    code: string;
    field?: string;
    details?: any;
  };
  errors?: Array<{
    field: string;
    message: string;
    value?: any;
  }>;
  retryAfter?: number;
}

interface SequelizeError extends Error {
  errors?: Array<{
    path: string;
    message: string;
    value: any;
  }>;
}

interface ExpressValidatorError {
  array(): Array<{
    path?: string;
    param?: string;
    msg: string;
    value: any;
  }>;
}

type ControllerFunction = (req: Request, res: Response, next: NextFunction) => Promise<void> | void;

/**
 * Centralized error handling for controllers
 * Maintains existing behavior while reducing duplication
 */
export const handleControllerError = (
  res: Response,
  error: any,
  context: string,
  defaultMessage: string = 'Internal server error'
): Response<ErrorResponse> => {
  // Log the error with context
  logger.error(`${context}: ${error.message}`, {
    stack: error.stack,
    name: error.name,
  });

  // Handle standardized errors (preserve existing behavior)
  if (error instanceof ValidationError) {
    return res.status(400).json({
      success: false,
      message: error.message,
      error: {
        code: error.code || 'VALIDATION_ERROR',
        ...(error.field && { field: error.field }),
        ...(error.details && { details: error.details }),
      },
    });
  }

  if (error instanceof AuthenticationError) {
    return res.status(401).json({
      success: false,
      message: error.message,
      error: {
        code: error.code || 'AUTHENTICATION_ERROR',
        ...(error.details && { details: error.details }),
      },
    });
  }

  if (error instanceof AuthorizationError) {
    return res.status(403).json({
      success: false,
      message: error.message,
      error: {
        code: error.code || 'AUTHORIZATION_ERROR',
      },
    });
  }

  if (error instanceof NotFoundError) {
    return res.status(404).json({
      success: false,
      message: error.message,
      error: {
        code: error.code || 'NOT_FOUND',
      },
    });
  }

  if (error instanceof ConflictError) {
    return res.status(409).json({
      success: false,
      message: error.message,
      error: {
        code: error.code || 'CONFLICT',
      },
    });
  }

  if (error instanceof RateLimitError) {
    const response: ErrorResponse = {
      success: false,
      message: error.message,
      error: {
        code: error.code || 'RATE_LIMIT_EXCEEDED',
      },
    };

    if (error.retryAfter) {
      res.setHeader('Retry-After', String(error.retryAfter));
      response.retryAfter = error.retryAfter;
    }

    return res.status(429).json(response);
  }

  // Handle Sequelize errors (preserve existing behavior)
  if (error.name === 'SequelizeUniqueConstraintError') {
    const sequelizeError = error as SequelizeError;
    return res.status(400).json({
      success: false,
      message: 'A record with this information already exists',
      error: {
        code: 'DUPLICATE_ENTRY',
        field: sequelizeError.errors?.[0]?.path,
      },
    });
  }

  if (error.name === 'SequelizeValidationError') {
    const sequelizeError = error as SequelizeError;
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: sequelizeError.errors?.map((err) => ({
        field: err.path,
        message: err.message,
        value: err.value,
      })) || [],
    });
  }

  if (error.name === 'SequelizeForeignKeyConstraintError') {
    return res.status(400).json({
      success: false,
      message: 'Invalid reference to related data',
      error: {
        code: 'FOREIGN_KEY_CONSTRAINT',
      },
    });
  }

  if (error.name === 'SequelizeDatabaseError') {
    return res.status(500).json({
      success: false,
      message: 'Database operation failed',
      error: {
        code: 'DATABASE_ERROR',
      },
    });
  }

  // Handle express-validator errors
  if (error.array && typeof error.array === 'function') {
    const validatorError = error as ExpressValidatorError;
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: validatorError.array().map((err) => ({
        field: err.path || err.param || 'unknown',
        message: err.msg,
        value: err.value,
      })),
    });
  }

  // Default error response (preserve existing behavior)
  return res.status(500).json({
    success: false,
    message: defaultMessage,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
    },
  });
};

/**
 * Create a standardized error for controllers
 * Maintains compatibility with existing createControllerError usage
 */
export const createControllerError = (error: any, defaultMessage?: string): Error => {
  if (
    error instanceof ValidationError ||
    error instanceof AuthenticationError ||
    error instanceof NotFoundError ||
    error instanceof AuthorizationError ||
    error instanceof ConflictError ||
    error instanceof RateLimitError
  ) {
    return error;
  }

  // For non-standardized errors, create a generic error
  return new Error(defaultMessage || error.message || 'An error occurred');
};

/**
 * Async wrapper to catch errors and pass them to error handler
 * Maintains existing try-catch behavior
 */
export const asyncHandler = (fn: ControllerFunction) => {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

/**
 * Wrapper for controller methods that automatically handles errors
 * Reduces boilerplate in controllers
 */
export const withErrorHandling = (controllerFn: ControllerFunction, context: string) => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await controllerFn(req, res, next);
    } catch (error) {
      handleControllerError(res, error, context);
    }
  };
};