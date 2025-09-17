import logger from "../config/logger.ts";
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
} from "./standardErrors.ts";

/**
 * Centralized error handling for controllers
 * Maintains existing behavior while reducing duplication
 */
export const handleControllerError = (
  res,
  error,
  context,
  defaultMessage = "Internal server error",
) => {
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
        code: error.code || "VALIDATION_ERROR",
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
        code: error.code || "AUTHENTICATION_ERROR",
        ...(error.details && { details: error.details }),
      },
    });
  }

  if (error instanceof AuthorizationError) {
    return res.status(403).json({
      success: false,
      message: error.message,
      error: {
        code: error.code || "AUTHORIZATION_ERROR",
      },
    });
  }

  if (error instanceof NotFoundError) {
    return res.status(404).json({
      success: false,
      message: error.message,
      error: {
        code: error.code || "NOT_FOUND",
      },
    });
  }

  if (error instanceof ConflictError) {
    return res.status(409).json({
      success: false,
      message: error.message,
      error: {
        code: error.code || "CONFLICT",
      },
    });
  }

  if (error instanceof RateLimitError) {
    const response = {
      success: false,
      message: error.message,
      error: {
        code: error.code || "RATE_LIMIT_EXCEEDED",
      },
    };

    if (error.retryAfter) {
      res.setHeader("Retry-After", String(error.retryAfter));
      response.retryAfter = error.retryAfter;
    }

    return res.status(429).json(response);
  }

  // Handle Sequelize errors (preserve existing behavior)
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(400).json({
      success: false,
      message: "A record with this information already exists",
      error: {
        code: "DUPLICATE_ENTRY",
        field: error.errors?.[0]?.path,
      },
    });
  }

  if (error.name === "SequelizeValidationError") {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: error.errors.map((err) => ({
        field: err.path,
        message: err.message,
        value: err.value,
      })),
    });
  }

  if (error.name === "SequelizeForeignKeyConstraintError") {
    return res.status(400).json({
      success: false,
      message: "Invalid reference to related data",
      error: {
        code: "FOREIGN_KEY_CONSTRAINT",
      },
    });
  }

  if (error.name === "SequelizeDatabaseError") {
    return res.status(500).json({
      success: false,
      message: "Database operation failed",
      error: {
        code: "DATABASE_ERROR",
      },
    });
  }

  // Handle express-validator errors
  if (error.array && typeof error.array === "function") {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: error.array().map((err) => ({
        field: err.path || err.param,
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
      code: "INTERNAL_SERVER_ERROR",
    },
  });
};

/**
 * Create a standardized error for controllers
 * Maintains compatibility with existing createControllerError usage
 */
export const createControllerError = (error, defaultMessage) => {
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
  return new Error(defaultMessage || error.message || "An error occurred");
};

/**
 * Async wrapper to catch errors and pass them to error handler
 * Maintains existing try-catch behavior
 */
export const asyncHandler = (fn) => {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

/**
 * Wrapper for controller methods that automatically handles errors
 * Reduces boilerplate in controllers
 */
export const withErrorHandling = (controllerFn, context) => {
  return async (req, res, next) => {
    try {
      await controllerFn(req, res, next);
    } catch (error) {
      handleControllerError(res, error, context);
    }
  };
};
