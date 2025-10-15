/**
 * Standardized response helpers for controllers
 * Maintains existing response format behavior while reducing duplication
 */

import { Request, Response, NextFunction } from 'express';

// Type definitions
export type PlainObject = Record<string, unknown>;

interface SuccessResponse {
  success: true;
  message: string;
  data?: PlainObject | PlainObject[] | null;
  cached?: boolean;
  pagination?: any;
  warning?: string;
  [key: string]: any;
}

interface ErrorResponse {
  success: false;
  message: string;
  error?: {
    code: string;
    field?: string;
  };
  errors?: any[];
  retryAfter?: number;
  [key: string]: any;
}

type ApiResponse = SuccessResponse | ErrorResponse;

interface PaginationInfo {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<any>;

/**
 * Send success response
 * Maintains existing success response format
 */
export const sendSuccess = <T extends PlainObject | PlainObject[] | null = PlainObject | null>(
  res: Response,
  data: T = null as unknown as T,
  message: string = "Success",
  statusCode: number = 200,
  extra: Record<string, unknown> = {}
): Response => {
  const response: SuccessResponse = {
    success: true,
    message,
    ...extra,
  };

  // Only include data if it's not null/undefined
  if (data !== null && data !== undefined) {
    response.data = data;
  }

  return res.status(statusCode).json(response);
};

/**
 * Send error response
 * Maintains existing error response format
 */
export const sendError = (
  res: Response,
  message: string,
  statusCode: number = 400,
  errorCode: string | null = null,
  extra: Record<string, any> = {}
): Response => {
  const response: ErrorResponse = {
    success: false,
    message,
    ...extra,
  };

  // Include error code if provided
  if (errorCode) {
    response.error = { code: errorCode };
  }

  return res.status(statusCode).json(response);
};

/**
 * Send cached data response
 * Maintains existing cached response format
 */
export const sendCachedSuccess = (
  res: Response,
  data: any,
  cached: boolean = false,
  message: string = "Success"
): Response => {
  return sendSuccess(res, data, message, 200, { ...(cached && { cached: true }) });
};

/**
 * Send created response (201)
 * Maintains existing creation response format
 */
export const sendCreated = <T extends PlainObject | PlainObject[] = PlainObject>(
  res: Response,
  data: T,
  message: string = "Created successfully"
): Response => {
  return sendSuccess(res, data, message, 201);
};

/**
 * Send no content response (204)
 * Maintains existing deletion response behavior
 */
export const sendNoContent = (res: Response): Response => {
  return res.status(204).send();
};

/**
 * Send validation error response
 * Maintains existing validation error format
 */
export const sendValidationError = (
  res: Response,
  errors: any[] | string | object,
  message: string = "Validation failed"
): Response => {
  const response: ErrorResponse = {
    success: false,
    message,
  };

  // Handle different error formats
  if (Array.isArray(errors)) {
    response.errors = errors;
  } else if (typeof errors === "string") {
    response.message = errors;
  } else if (errors && typeof errors === "object") {
    response.errors = [errors];
  }

  return res.status(400).json(response);
};

/**
 * Send not found response
 * Maintains existing not found response format
 */
export const sendNotFound = (
  res: Response,
  message: string = "Resource not found"
): Response => {
  return sendError(res, message, 404, "NOT_FOUND");
};

/**
 * Send unauthorized response
 * Maintains existing unauthorized response format
 */
export const sendUnauthorized = (
  res: Response,
  message: string = "Unauthorized"
): Response => {
  return sendError(res, message, 401, "UNAUTHORIZED");
};

/**
 * Send forbidden response
 * Maintains existing forbidden response format
 */
export const sendForbidden = (
  res: Response,
  message: string = "Forbidden"
): Response => {
  return sendError(res, message, 403, "FORBIDDEN");
};

/**
 * Send conflict response
 * Maintains existing conflict response format
 */
export const sendConflict = (
  res: Response,
  message: string = "Conflict",
  field: string | null = null
): Response => {
  const extra = field ? { error: { code: "CONFLICT", field } } : { error: { code: "CONFLICT" } };
  return res.status(409).json({
    success: false,
    message,
    ...extra,
  });
};

/**
 * Send rate limit response
 * Maintains existing rate limit response format with retry-after header
 */
export const sendRateLimit = (
  res: Response,
  message: string = "Too many requests",
  retryAfter: number | null = null
): Response => {
  if (retryAfter) {
    res.setHeader("Retry-After", String(retryAfter));
  }

  const response: ErrorResponse = {
    success: false,
    message,
    error: { code: "RATE_LIMIT_EXCEEDED" },
  };

  if (retryAfter) {
    response.retryAfter = retryAfter;
  }

  return res.status(429).json(response);
};

/**
 * Send internal server error response
 * Maintains existing server error response format
 */
export const sendServerError = (
  res: Response,
  message: string = "Internal server error"
): Response => {
  return sendError(res, message, 500, "INTERNAL_SERVER_ERROR");
};

/**
 * Send paginated response
 * Maintains existing pagination response format
 */
export const sendPaginatedSuccess = <T extends PlainObject | PlainObject[] = PlainObject>(
  res: Response,
  data: T,
  pagination: PaginationInfo,
  message: string = "Success"
): Response => {
  return sendSuccess(res, data, message, 200, { pagination });
};

/**
 * Send response with warning
 * Maintains existing warning response format (used in dashboard fallbacks)
 */
export const sendSuccessWithWarning = <T extends PlainObject | PlainObject[] = PlainObject>(
  res: Response,
  data: T,
  warning: string,
  message: string = "Success"
): Response => {
  return sendSuccess(res, data, message, 200, { warning });
};

/**
 * Wrapper for async route handlers that automatically sends responses
 * Reduces boilerplate in simple CRUD operations
 */
export const asyncResponse = (handler: AsyncHandler) => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await handler(req, res, next);
      
      // If handler already sent response, don't send again
      if (res.headersSent) {
        return;
      }

      // If result is a response object, send it
      if (result && typeof result === "object" && "success" in result) {
        res.json(result);
        return;
      }

      // Default success response
      sendSuccess(res, result);
    } catch (error) {
      next(error);
    }
  };
};