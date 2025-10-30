import { Request, Response, NextFunction } from 'express';

export interface AuthError extends Error {
  code?: string;
  statusCode?: number;
}

export function handleAuthError(error: AuthError, req: Request, res: Response, next: NextFunction) {
  // If response already sent, delegate to default error handler
  if (res.headersSent) {
    return next(error);
  }

  // Determine status code
  const statusCode = error.statusCode || (error.code ? 401 : 500);
  
  // Prepare error response
  const errorResponse: any = {
    error: error.message || 'Authentication error',
    code: error.code || 'AUTH_ERROR',
  };

  // Add stack trace in development
  if (process.env.NODE_ENV === 'development') {
    errorResponse.stack = error.stack;
  }

  // Log error for monitoring
  console.error(`Auth Error [${errorResponse.code}]:`, error.message);

  res.status(statusCode).json(errorResponse);
}

export function createAuthError(message: string, code: string, statusCode: number = 401): AuthError {
  const error = new Error(message) as AuthError;
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

// Common auth errors
export const AuthErrors = {
  TOKEN_MISSING: () => createAuthError('Access token required', 'TOKEN_MISSING'),
  TOKEN_EXPIRED: () => createAuthError('Token expired', 'TOKEN_EXPIRED'),
  TOKEN_INVALID: () => createAuthError('Invalid token', 'TOKEN_INVALID'),
  SESSION_MISSING: () => createAuthError('Session ID required', 'SESSION_MISSING'),
  SESSION_EXPIRED: () => createAuthError('Session expired', 'SESSION_EXPIRED'),
  SESSION_INVALID: () => createAuthError('Invalid session', 'SESSION_INVALID'),
  INSUFFICIENT_PERMISSIONS: () => createAuthError('Insufficient permissions', 'INSUFFICIENT_PERMISSIONS', 403),
  USER_NOT_FOUND: () => createAuthError('User not found', 'USER_NOT_FOUND', 404),
  ACCOUNT_LOCKED: () => createAuthError('Account locked', 'ACCOUNT_LOCKED', 423),
};