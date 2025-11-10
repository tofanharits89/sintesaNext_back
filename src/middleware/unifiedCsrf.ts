/**
 * Unified CSRF Protection Middleware
 * 
 * Replaces the csrf-csrf middleware with a unified implementation
 * that fixes synchronization issues between frontend and backend
 */

import { Request, Response, NextFunction } from 'express';
import logger from '../config/logger.js';
import { resolveIdentifierForValidation, validateCSRFToken } from '../utils/csrfUnified.js';

/**
 * Custom CSRF validation middleware
 */
export async function unifiedCsrfProtection(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const FAIL_CLOSED = process.env.CSRF_ENFORCE_FAIL_CLOSED !== 'false';
  const method = req.method?.toLowerCase();

  // Skip validation for safe methods
  if (['get', 'head', 'options'].includes(method)) {
    return next();
  }

  // CRITICAL FIX: Skip CSRF validation if authentication hasn't been checked yet
  // or if authentication already failed (to avoid double error messages)
  // Only validate CSRF for authenticated routes
  if (!(req as any)._authPassed) {
    logger.debug('[CSRF] Skipping validation - authentication not checked or failed', {
      method: req.method,
      path: req.path,
      authPassed: (req as any)._authPassed,
    });
    return next();
  }

  const identifier = resolveIdentifierForValidation(req);
  if (!identifier) {
    logger.warn('[CSRF] Missing CSRF identifier', {
      method: req.method,
      path: req.path,
    });

    res.status(403).json({
      success: false,
      message: 'Missing CSRF session',
      code: 'EBADCSRFTOKEN',
      error: { code: 'EBADCSRFTOKEN', message: 'No CSRF session established for request' },
    });
    return;
  }

  try {
    // Validate CSRF token
    const result = await validateCSRFToken(req, identifier);

    if (!result.valid) {
      logger.warn('[CSRF] Validation failed', {
        method: req.method,
        path: req.path,
        identifier: `${identifier.type}:${identifier.value.substring(0, 8)}...`,
        error: result.error,
        detail: result.detail,
        providedHeaders: {
          'x-csrf-token': !!req.headers['x-csrf-token'],
          'X-CSRF-Token': !!req.headers['X-CSRF-Token'],
          'X-XSRF-TOKEN': !!req.headers['X-XSRF-TOKEN']
        }
      });

      res.status(403).json({
        success: false,
        message: 'Invalid CSRF token',
        code: 'EBADCSRFTOKEN',
        error: { code: 'EBADCSRFTOKEN', message: result.error || 'Invalid CSRF token' }
      });
      return;
    }

    logger.debug('[CSRF] Validation successful', {
      method: req.method,
      path: req.path,
      identifier: `${identifier.type}:${identifier.value.substring(0, 8)}...`,
      header: result.detail?.headerName,
    });

    next();
  } catch (error: any) {
    logger.error('[CSRF] Validation error', {
      error: error.message,
      stack: error.stack,
      method: req.method,
      path: req.path,
      identifier: `${identifier.type}:${identifier.value.substring(0, 8)}...`
    });

    if (FAIL_CLOSED) {
      logger.warn('[CSRF] Validation error - failing closed');
      res.status(403).json({
        success: false,
        message: 'CSRF validation error',
        code: 'EBADCSRFTOKEN',
        error: { code: 'EBADCSRFTOKEN', message: 'Validator error' },
      });
      return;
    }

    logger.warn('[CSRF] Validation error - allowing request through (fail open)');
    next();
  }
}

/**
 * Wrapper function to create middleware with options
 */
export function createUnifiedCsrfMiddleware(options: {
  enabled?: boolean;
  exemptPaths?: string[];
} = {}) {
  const { enabled = true, exemptPaths = [] } = options;
  
  return async (req: Request, res: Response, next: NextFunction) => {
    // Check if CSRF is enabled
    if (!enabled) {
      return next();
    }
    
    // Check if path is exempt
    // Express modifies req.path based on mount point; when mounted at 
    // app.use('/api', middleware), req.path will exclude '/api'.
    // Normalize by checking multiple candidates.
    const candidates = [
      req.path,
      `${req.baseUrl || ''}${req.path || ''}`,
      (req as any).originalUrl,
    ].filter(Boolean) as string[];

    // Only exempt login by default; logout should be CSRF-protected
    const defaultExemptTails = ['/auth/login'];

    const isExempt =
      exemptPaths.some((p) =>
        candidates.some((c) => typeof c === 'string' && (c === p || c.endsWith(p)))
      ) ||
      candidates.some((c) => defaultExemptTails.some((t) => c.endsWith(t)));

    if (isExempt) {
      logger.debug('[CSRF] Path exempt from validation', { path: req.path, baseUrl: (req as any).baseUrl, originalUrl: (req as any).originalUrl });
      return next();
    }
    
    // Apply unified CSRF protection
    return unifiedCsrfProtection(req, res, next);
  };
}

export default unifiedCsrfProtection;
