/**
 * Standardized response helpers for controllers
 * Maintains existing response format behavior while reducing duplication
 */

/**
 * Send success response
 * Maintains existing success response format
 */
export const sendSuccess = (res, data = null, message = "Success", statusCode = 200, extra = {}) => {
  const response = {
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
export const sendError = (res, message, statusCode = 400, errorCode = null, extra = {}) => {
  const response = {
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
export const sendCachedSuccess = (res, data, cached = false, message = "Success") => {
  return sendSuccess(res, data, message, 200, { ...(cached && { cached: true }) });
};

/**
 * Send created response (201)
 * Maintains existing creation response format
 */
export const sendCreated = (res, data, message = "Created successfully") => {
  return sendSuccess(res, data, message, 201);
};

/**
 * Send no content response (204)
 * Maintains existing deletion response behavior
 */
export const sendNoContent = (res) => {
  return res.status(204).send();
};

/**
 * Send validation error response
 * Maintains existing validation error format
 */
export const sendValidationError = (res, errors, message = "Validation failed") => {
  const response = {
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
export const sendNotFound = (res, message = "Resource not found") => {
  return sendError(res, message, 404, "NOT_FOUND");
};

/**
 * Send unauthorized response
 * Maintains existing unauthorized response format
 */
export const sendUnauthorized = (res, message = "Unauthorized") => {
  return sendError(res, message, 401, "UNAUTHORIZED");
};

/**
 * Send forbidden response
 * Maintains existing forbidden response format
 */
export const sendForbidden = (res, message = "Forbidden") => {
  return sendError(res, message, 403, "FORBIDDEN");
};

/**
 * Send conflict response
 * Maintains existing conflict response format
 */
export const sendConflict = (res, message = "Conflict", field = null) => {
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
export const sendRateLimit = (res, message = "Too many requests", retryAfter = null) => {
  if (retryAfter) {
    res.setHeader("Retry-After", String(retryAfter));
  }

  const response = {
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
export const sendServerError = (res, message = "Internal server error") => {
  return sendError(res, message, 500, "INTERNAL_SERVER_ERROR");
};

/**
 * Send paginated response
 * Maintains existing pagination response format
 */
export const sendPaginatedSuccess = (res, data, pagination, message = "Success") => {
  return sendSuccess(res, data, message, 200, { pagination });
};

/**
 * Send response with warning
 * Maintains existing warning response format (used in dashboard fallbacks)
 */
export const sendSuccessWithWarning = (res, data, warning, message = "Success") => {
  return sendSuccess(res, data, message, 200, { warning });
};

/**
 * Wrapper for async route handlers that automatically sends responses
 * Reduces boilerplate in simple CRUD operations
 */
export const asyncResponse = (handler) => {
  return async (req, res, next) => {
    try {
      const result = await handler(req, res, next);
      
      // If handler already sent response, don't send again
      if (res.headersSent) {
        return;
      }

      // If result is a response object, send it
      if (result && typeof result === "object" && "success" in result) {
        return res.json(result);
      }

      // Default success response
      return sendSuccess(res, result);
    } catch (error) {
      next(error);
    }
  };
};