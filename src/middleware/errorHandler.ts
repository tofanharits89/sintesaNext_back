import { createErrorResponse } from "../utils/responseUtils.js";
import { createUserFriendlyError } from "../utils/errorHandling.js";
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
  CSRFError,
} from "../utils/standardErrors.js";
import logger from "../config/logger.js";
import { validationResult } from "express-validator";
import { v4 as uuidv4 } from "uuid";

export function errorHandler(err: any, req: any, res: any, next: any) {
  let standardError = err instanceof StandardError ? err : createStandardError(err);

  if (!standardError.requestId && req.id) {
    standardError.requestId = req.id;
  }

  // Log error with security considerations
  logErrorSecurely(standardError, req);

  const userFriendlyError = createUserFriendlyError(standardError.type, standardError.message, {
    field: standardError.field,
    // Don't pass raw details to user-friendly error
  });

  const friendlyMessage = (userFriendlyError as any)?.message ?? (userFriendlyError as any)?.error?.message ?? standardError.message;
  const errorResponse: any = createErrorResponse(
    standardError.type,
    friendlyMessage,
    {
      code: standardError.code,
      requestId: standardError.requestId,
      // Only include field info for validation errors
      ...(standardError.field && standardError.type === 'validation' && { field: standardError.field }),
      // Never expose raw stack traces or internal details in production
      ...(process.env.NODE_ENV === "development" && {
        details: sanitizeErrorDetails(standardError.details),
        stack: (standardError as any).stack,
      }),
    },
  );

  errorResponse.path = req.originalUrl || req.path;
  errorResponse.timestamp = standardError.timestamp;

  const statusCode = (standardError as any).statusCode || 500;

  // Log response without sensitive information
  logger.info(`[ERROR HANDLER] Response sent:`, {
    statusCode,
    errorType: standardError.type,
    requestId: standardError.requestId,
    path: req.originalUrl,
    debugTrace: req.headers?.["x-debug-trace"],
    debugSource: req.headers?.["x-debug-source"],
    // Don't log raw error messages in production
    ...(process.env.NODE_ENV === "development" && { message: standardError.message })
  });

  const retryAfterVal =
    (standardError as any)?.details?.retryAfter || (standardError as any).retryAfter;
  if ((statusCode === 429 || standardError.type === "rate_limit") && retryAfterVal) {
    try {
      res.setHeader("Retry-After", String(retryAfterVal));
    } catch {}
    errorResponse.retryAfter = retryAfterVal;
  }

  res.status(statusCode).json(errorResponse);
}

/**
 * Secure logging function that prevents information disclosure
 */
function logErrorSecurely(error: StandardError, req: any) {
  const isDevelopment = process.env.NODE_ENV === "development";

  const logData = {
    requestId: error.requestId,
    errorType: error.type,
    statusCode: (error as any).statusCode,
    path: req.originalUrl,
    method: req.method,
    userId: req.user?.id,
    debugTrace: req.headers?.["x-debug-trace"],
    debugSource: req.headers?.["x-debug-source"],
    // Only include detailed error information in development
    ...(isDevelopment && {
      message: error.message,
      details: error.details,
      stack: (error as any).stack,
    }),
  };

  // Use appropriate log level based on error type
  if (isClientError(error.type)) {
    logger.warn(`Client error: ${error.type}`, logData);
  } else {
    logger.error(`Server error: ${error.type}`, logData);
  }
}

/**
 * Check if error is a client error (4xx status codes)
 */
function isClientError(errorType: string): boolean {
  const clientErrorTypes = [
    'validation',
    'authentication',
    'authorization',
    'not_found',
    'conflict',
    'rate_limit',
    'csrf'
  ];
  return clientErrorTypes.includes(errorType);
}

/**
 * Sanitize error details to prevent information disclosure
 */
function sanitizeErrorDetails(details: any): any {
  if (!details) return null;

  // Remove sensitive patterns from details
  const sensitivePatterns = [
    /password/i,
    /token/i,
    /secret/i,
    /key/i,
    /credential/i,
    /auth/i,
    /database/i,
    /sql/i,
    /internal/i,
    /stack trace/i,
  ];

  const sanitizeString = (str: string): string => {
    if (typeof str !== 'string') return str;
    return str.replace(/\b\w*password\w*\b/gi, '[REDACTED]')
             .replace(/\b\w*token\w*\b/gi, '[REDACTED]')
             .replace(/\b\w*secret\w*\b/gi, '[REDACTED]')
             .replace(/\b\w*key\w*\b/gi, '[REDACTED]');
  };

  const sanitizeObj = (obj: any): any => {
    if (typeof obj !== 'object' || obj === null) return sanitizeString(obj);

    const sanitized: any = {};
    for (const [key, value] of Object.entries(obj)) {
      // Skip sensitive keys entirely
      if (sensitivePatterns.some(pattern => pattern.test(key))) {
        sanitized[key] = '[REDACTED]';
      } else if (typeof value === 'object') {
        sanitized[key] = sanitizeObj(value);
      } else if (typeof value === 'string') {
        sanitized[key] = sanitizeString(value);
      } else {
        sanitized[key] = value;
      }
    }
    return sanitized;
  };

  return sanitizeObj(details);
}

export function asyncHandler(fn: any) {
  return (req: any, res: any, next: any) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function handleValidationErrors(req: any, res: any, next: any) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const validationError = ValidationError.fromExpressValidator(errors.array());
    return next(validationError);
  }
  next();
}

export function notFoundHandler(req: any, res: any, next: any) {
  const notFoundError = new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`, {
    method: req.method,
    path: req.originalUrl,
  });
  next(notFoundError);
}

export function csrfErrorHandler(err: any, req: any, res: any, next: any) {
  if (err.code === "EBADCSRFTOKEN") {
    const csrfError = new CSRFError("Token CSRF tidak valid. Silakan muat ulang halaman dan coba lagi.");
    return next(csrfError);
  }
  next(err);
}

export function rateLimitErrorHandler(err: any, req: any, res: any, next: any) {
  if (err.status === 429 || err.statusCode === 429) {
    const rateLimitError = new RateLimitError("Terlalu banyak permintaan. Silakan coba lagi nanti.", {
      retryAfter: err.retryAfter || 900,
      limit: err.limit,
      remaining: err.remaining,
    });
    return next(rateLimitError);
  }
  next(err);
}

export function databaseErrorHandler(err: any, req: any, res: any, next: any) {
  if (err.name && err.name.startsWith("Sequelize")) {
    const dbError = DatabaseError.fromSequelizeError(err);
    return next(dbError);
  }
  next(err);
}

export function jwtErrorHandler(err: any, req: any, res: any, next: any) {
  if (err.name === "JsonWebTokenError") {
    const authError = new AuthenticationError("Token autentikasi tidak valid", {
      reason: "malformed_token",
    });
    return next(authError);
  }
  if (err.name === "TokenExpiredError") {
    const authError = new AuthenticationError("Token autentikasi telah kedaluwarsa", {
      reason: "expired_token",
      expiredAt: err.expiredAt,
    });
    return next(authError);
  }
  next(err);
}

export function fileUploadErrorHandler(err: any, req: any, res: any, next: any) {
  if (err.code === "LIMIT_FILE_SIZE") {
    const uploadError = new FileUploadError("Ukuran file melebihi batas maksimum yang diizinkan", {
      maxSize: err.limit,
      field: err.field,
    });
    return next(uploadError);
  }
  if (err.code === "LIMIT_FILE_COUNT") {
    const uploadError = new FileUploadError("Terlalu banyak file yang diunggah", {
      maxCount: err.limit,
      field: err.field,
    });
    return next(uploadError);
  }
  if (err.code === "LIMIT_UNEXPECTED_FILE") {
    const uploadError = new FileUploadError("Field file tidak terduga", { field: err.field });
    return next(uploadError);
  }
  next(err);
}

export function createControllerError(
  type: any,
  message: string,
  statusCode = 500,
  details: any = null,
  field: string | null = null,
) {
  const ErrorClass = getErrorClassByType(type);
  return new ErrorClass(message, details, field);
}

function getErrorClassByType(type: string) {
  const errorMap: Record<string, any> = {
    validation: ValidationError,
    authentication: AuthenticationError,
    authorization: AuthorizationError,
    not_found: NotFoundError,
    conflict: ConflictError,
    rate_limit: RateLimitError,
    database: DatabaseError,
    external_service: ExternalServiceError,
    business_logic: BusinessLogicError,
    file_upload: FileUploadError,
    csrf: CSRFError,
  };
  return errorMap[type] || StandardError;
}

export function addRequestId(req: any, res: any, next: any) {
  req.id = req.headers["x-request-id"] || uuidv4();
  res.setHeader("X-Request-ID", req.id);
  next();
}

export default errorHandler;
