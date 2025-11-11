/**
 * Simplified CSRF Protection Middleware
 *
 * Replaces the complex version-suffix based CSRF with a simplified implementation:
 * - Single cache key format: csrf:sid:{hash}
 * - No version suffix complexity
 * - Atomic cache operations
 * - Clear token lifecycle
 *
 * This middleware should be used in place of unifiedCsrfProtection
 */

import { Request, Response, NextFunction } from 'express';
import logger from '../config/logger.js';
import {
  getCsrfIdentifierFromRequest,
  validateCSRFToken,
  generateCSRFResponse,
  type SimpleCsrfIdentifier,
} from '../utils/csrfSimple.js';

/**
 * Simplified CSRF protection middleware
 */
export async function simpleCsrfProtection(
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

  // Determine if this request targets the logout endpoint. We must protect
  // logout with CSRF even if authenticate() hasn't run and _authPassed is false.
  const pathStr = (req as any).path || '';
  const baseUrlStr = (req as any).baseUrl || '';
  const originalUrlStr = (req as any).originalUrl || '';
  const _candidates = [pathStr, `${baseUrlStr}${pathStr}`, originalUrlStr].filter(Boolean) as string[];
  const isLogoutPath = _candidates.some((c) => typeof c === 'string' && c.endsWith('/auth/logout'));

  // Only validate for authenticated routes by default, but ALWAYS validate
  // for the logout endpoint to prevent CSRF logout.
  if (!(req as any)._authPassed && !isLogoutPath) {
    logger.debug('[CSRF-Simple] Skipping validation - authentication not checked', {
      method: req.method,
      path: req.path,
    });
    return next();
  }

  try {
    const identifier = getCsrfIdentifierFromRequest(req);

    if (!identifier) {
      logger.warn('[CSRF-Simple] Missing CSRF identifier', {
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

    const result = await validateCSRFToken(req, identifier);

    if (!result.valid) {
      logger.warn('[CSRF-Simple] Validation failed', {
        method: req.method,
        path: req.path,
        error: result.error,
        detail: result.detail,
        providedHeaders: {
          'x-csrf-token': !!req.headers['x-csrf-token'],
          'X-CSRF-Token': !!req.headers['X-CSRF-Token'],
          'X-XSRF-TOKEN': !!req.headers['X-XSRF-TOKEN'],
        },
      });

      res.status(403).json({
        success: false,
        message: 'Invalid CSRF token',
        code: 'EBADCSRFTOKEN',
        error: { code: 'EBADCSRFTOKEN', message: result.error || 'Invalid CSRF token' },
      });
      return;
    }

    logger.debug('[CSRF-Simple] Validation successful', {
      method: req.method,
      path: req.path,
      detail: result.detail,
    });

    next();
  } catch (error: any) {
    logger.error('[CSRF-Simple] Validation error', {
      error: error.message,
      stack: error.stack,
      method: req.method,
      path: req.path,
    });

    if (FAIL_CLOSED) {
      logger.warn('[CSRF-Simple] Validation error - failing closed');
      res.status(403).json({
        success: false,
        message: 'CSRF validation error',
        code: 'EBADCSRFTOKEN',
        error: { code: 'EBADCSRFTOKEN', message: 'Validator error' },
      });
      return;
    }

    logger.warn('[CSRF-Simple] Validation error - allowing request through (fail open)');
    next();
  }
}

/**
 * Wrapper function to create middleware with options
 */
export function createSimpleCsrfMiddleware(options: {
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
      logger.debug('[CSRF-Simple] Path exempt from validation', {
        path: req.path,
        baseUrl: (req as any).baseUrl,
      });
      return next();
    }

    // Apply simplified CSRF protection
    return simpleCsrfProtection(req, res, next);
  };
}

export default simpleCsrfProtection;
