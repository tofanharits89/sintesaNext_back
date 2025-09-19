import { v4 as uuidv4 } from "uuid";
import logger from "../config/logger.js";

export type ErrorDetails = any;

export class StandardError extends Error {
  code: string;
  type: string;
  statusCode: number;
  details: ErrorDetails | null;
  field: string | null;
  timestamp: string;
  requestId: string;

  constructor(message: string, code: string, type: string, statusCode = 500, details: ErrorDetails | null = null, field: string | null = null) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.type = type;
    this.statusCode = statusCode;
    this.details = details;
    this.field = field;
    this.timestamp = new Date().toISOString();
    this.requestId = uuidv4();
    Error.captureStackTrace?.(this, new.target as any);
  }

  toResponse(path: string | null = null, includeStack = false) {
    const response: any = {
      success: false,
      message: this.message,
      error: {
        code: this.code,
        type: this.type,
        ...(this.details && { details: this.details }),
        ...(this.field && { field: this.field }),
      },
      timestamp: this.timestamp,
      ...(path && { path }),
      requestId: this.requestId,
    };

    if (includeStack && process.env.NODE_ENV !== "production") {
      response.error.stack = this.stack;
    }

    return response;
  }
}

export class ValidationError extends StandardError {
  constructor(message: string, field: string | null = null, details: ErrorDetails | null = null) {
    super(message, "VALIDATION_ERROR", "validation", 400, details, field);
  }
  static fromExpressValidator(errors: any[]) {
    const firstError: any = errors[0];
    return new ValidationError(firstError.msg, firstError.path || firstError.param, { validationErrors: errors });
  }
}

export class AuthenticationError extends StandardError {
  constructor(message = "Authentication failed", details: ErrorDetails | null = null) {
    super(message, "AUTHENTICATION_ERROR", "authentication", 401, details);
  }
}

export class AuthorizationError extends StandardError {
  constructor(message = "Access denied", details: ErrorDetails | null = null) {
    super(message, "AUTHORIZATION_ERROR", "authorization", 403, details);
  }
}

export class NotFoundError extends StandardError {
  constructor(message = "Resource not found", resource: any = null) {
    super(message, "NOT_FOUND_ERROR", "not_found", 404, resource ? { resource } : null);
  }
}

export class ConflictError extends StandardError {
  constructor(message = "Resource conflict", details: ErrorDetails | null = null) {
    super(message, "CONFLICT_ERROR", "conflict", 409, details);
  }
}

export class RateLimitError extends StandardError {
  retryAfter?: number;

  constructor(message = "Too many requests", details: ErrorDetails | null = null, retryAfter?: number) {
    super(message, "RATE_LIMIT_ERROR", "rate_limit", 429, details);
    this.retryAfter = retryAfter;
  }
}

export class DatabaseError extends StandardError {
  constructor(message = "Database operation failed", details: ErrorDetails | null = null) {
    super(message, "DATABASE_ERROR", "database", 500, details);
  }
  static fromSequelizeError(error: any) {
    let message = "Database operation failed";
    let details: any = null;
    switch (error.name) {
      case "SequelizeValidationError":
        message = "Database validation failed";
        details = { validationErrors: error.errors };
        break;
      case "SequelizeUniqueConstraintError":
        message = "Duplicate entry found";
        details = { fields: error.fields };
        break;
      case "SequelizeForeignKeyConstraintError":
        message = "Foreign key constraint violation";
        details = { table: error.table, fields: error.fields };
        break;
      case "SequelizeConnectionError":
        message = "Database connection failed";
        break;
      default:
        details = { originalError: error.message };
    }
    return new DatabaseError(message, details);
  }
}

export class ExternalServiceError extends StandardError {
  constructor(message = "External service error", service: string | null = null, details: ErrorDetails | null = null) {
    super(message, "EXTERNAL_SERVICE_ERROR", "external_service", 502, { service, ...(details || {}) });
  }
}

export class BusinessLogicError extends StandardError {
  constructor(message: string, details: ErrorDetails | null = null) {
    super(message, "BUSINESS_LOGIC_ERROR", "business_logic", 400, details);
  }
}

export class FileUploadError extends StandardError {
  constructor(message = "File upload failed", details: ErrorDetails | null = null) {
    super(message, "FILE_UPLOAD_ERROR", "file_upload", 400, details);
  }
}

export class CSRFError extends StandardError {
  constructor(message = "Invalid CSRF token") {
    super(message, "CSRF_ERROR", "csrf", 403);
  }
}

export function createStandardError(error: any, defaultMessage = "An error occurred"): StandardError {
  if (error instanceof StandardError) {
    return error;
  }
  if (error?.name && typeof error.name === "string" && error.name.startsWith("Sequelize")) {
    return DatabaseError.fromSequelizeError(error);
  }
  if (error?.name === "JsonWebTokenError" || error?.name === "TokenExpiredError") {
    return new AuthenticationError("Invalid or expired token", { originalError: error.message });
  }
  if (typeof (error as any)?.array === "function") {
    return ValidationError.fromExpressValidator((error as any).array());
  }
  if ((error as any)?.code === "EBADCSRFTOKEN") {
    return new CSRFError();
  }
  return new StandardError(
    error?.message || defaultMessage,
    "INTERNAL_ERROR",
    "internal",
    (error as any)?.status || (error as any)?.statusCode || 500,
    process.env.NODE_ENV !== "production" ? { originalError: error?.message, stack: error?.stack } : null,
  );
}

export function logError(error: StandardError, req: any = null) {
  const logData: any = {
    error: error.message,
    code: error.code,
    type: error.type,
    requestId: error.requestId,
    ...(req && {
      method: req.method,
      path: req.path,
      userAgent: req.headers?.["user-agent"],
      ip: req.ip,
    }),
  };

  if (error.statusCode >= 500) {
    logger.error("Server Error:", logData);
  } else if (error.statusCode >= 400) {
    logger.warn("Client Error:", logData);
  } else {
    logger.info("Error:", logData);
  }

  if (error.statusCode >= 500 && process.env.NODE_ENV !== "production") {
    logger.error("Stack trace:", (error as any).stack);
  }
}

