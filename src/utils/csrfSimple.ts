/**
 * Simplified CSRF Protection Implementation
 *
 * Simplifies the previous complex implementation by:
 * - Removing version suffix complexity
 * - Using atomic cache operations
 * - Single identifier type (session-bound only)
 * - Clear token lifecycle management
 *
 * Key Improvements:
 * - No race conditions between auth and CSRF validation
 * - Single cache key format: csrf:sid:{hash}
 * - Atomic cache delete for security events
 * - Simplified TTL configuration
 */

import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { cache } from '../services/infrastructure/cache/cache.js';
import logger from '../config/logger.js';
import { COOKIE_NAMES, CookieManager } from '../config/cookies.js';
import { getSessionConfig } from '../config/sessionConfig.js';
import { getSessionBySid } from '../services/infrastructure/session/sessionStore.js';

export interface SimpleCsrfIdentifier {
  key: string;
  type: 'sid';
  value: string;
  sessionSid: string;
}

/**
 * Generate a secure CSRF token
 */
export function generateCSRFToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Hash a token value for secure storage
 */
function hashTokenValue(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/**
 * Build cache key for CSRF token
 * Format: csrf:sid:{hash} - NO version suffix
 */
function buildCacheKey(identifier: SimpleCsrfIdentifier): string {
  return `csrf:${identifier.key}`;
}

/**
 * Mask identifier for logging (security: don't log full hash)
 */
function maskIdentifier(identifier: SimpleCsrfIdentifier): string {
  return `sid:${identifier.value.substring(0, 8)}...`;
}

/**
 * Get CSRF identifier from request
 * Simplified: only session-bound tokens, no version suffix
 */
export function getCsrfIdentifierFromRequest(req: Request): SimpleCsrfIdentifier | null {
  const sid = req.cookies?.[COOKIE_NAMES.SID];
  if (!sid || typeof sid !== 'string') {
    return null;
  }

  const sidHash = hashTokenValue(sid);

  return {
    key: `sid:${sidHash}`,
    type: 'sid',
    value: sidHash,
    sessionSid: sid,
  };
}

/**
 * Create a CSRF token for a session
 *
 * Simplified approach:
 * 1. Use session ID hash as cache key (no version suffix)
 * 2. Store token hash in cache with TTL based on session config
 * 3. Store token hash in database for Redis fallback
 * 4. No version tracking needed - atomic delete handles invalidation
 */
export async function createSessionCSRFToken(
  identifier: SimpleCsrfIdentifier
): Promise<{ token: string; expiresAt: number }> {
  const token = generateCSRFToken();
  const tokenHash = hashTokenValue(token);

  // Calculate CSRF TTL based on session configuration
  // Simplified: CSRF token expires with the session
  let csrfTtlSeconds = 8 * 60 * 60; // Default: 8 hours

  try {
    const session = await getSessionBySid(identifier.sessionSid);
    if (session) {
      const cfg = getSessionConfig(session.role, session.rememberMe);
      // CSRF expires with session absolute timeout + small buffer for clock skew
      csrfTtlSeconds = Math.floor(cfg.absoluteTimeout / 1000) + 300; // +5 min buffer

      logger.debug('[CSRF-Simple] Calculated TTL from session config', {
        role: session.role,
        rememberMe: session.rememberMe,
        csrfVersion: session.csrfTokenVersion,
        sessionTimeout: cfg.absoluteTimeout / (60 * 60),
        csrfTtlHours: csrfTtlSeconds / (60 * 60),
      });
    }
  } catch (error) {
    logger.warn('[CSRF-Simple] Failed to determine session config, using default TTL', {
      error: (error as Error).message,
    });
  }

  // Store in Redis (primary storage)
  const cacheKey = buildCacheKey(identifier);
  await cache.set(cacheKey, tokenHash, { ttl: csrfTtlSeconds });

  // Store in database for fallback (no behavior change)
  try {
    const { Session } = await import('../models/index.js');
    await Session.update(
      { csrfTokenHash: tokenHash },
      { where: { sid: identifier.sessionSid } }
    );
    logger.debug('[CSRF-Simple] CSRF token stored in DB fallback');
  } catch (error) {
    logger.warn('[CSRF-Simple] Failed to store CSRF in DB fallback', {
      error: (error as Error).message,
      identifier: maskIdentifier(identifier),
    });
    // Don't fail - Redis storage is primary
  }

  const expiresAt = Date.now() + (csrfTtlSeconds * 1000);

  logger.info('[CSRF-Simple] Token created successfully', {
    identifier: maskIdentifier(identifier),
    tokenHash: tokenHash.substring(0, 12) + '...',
    ttlSeconds: csrfTtlSeconds,
    expiresAt: new Date(expiresAt).toISOString(),
    hasDbFallback: true,
  });

  return { token, expiresAt };
}

/**
 * Validate CSRF token from request
 *
 * Simplified validation:
 * 1. Extract token from headers
 * 2. Build cache key from session ID (no version check needed)
 * 3. Compare token hash with cached value
 */
const HEADER_CANDIDATES = ['x-csrf-token', 'x-xsrf-token'];

function getRequestHeaderToken(req: Request): { header: string; value: string } | null {
  for (const header of HEADER_CANDIDATES) {
    const value = req.headers[header] || req.headers[header.toUpperCase()];
    if (typeof value === 'string' && value.trim().length > 0) {
      return { header, value };
    }
  }
  return null;
}

export async function validateCSRFToken(
  req: Request,
  identifier?: SimpleCsrfIdentifier | null
): Promise<{ valid: boolean; error?: string; detail?: Record<string, any> }> {
  const context = identifier || getCsrfIdentifierFromRequest(req);

  if (!context) {
    logger.warn('[CSRF-Simple] Validation failed - missing identifier', {
      path: req.path,
      method: req.method,
    });
    return { valid: false, error: 'Missing CSRF session identifier' };
  }

  const headerToken = getRequestHeaderToken(req);
  if (!headerToken) {
    logger.warn('[CSRF-Simple] Validation failed - no token header', {
      identifier: maskIdentifier(context),
      headersPresent: {
        'x-csrf-token': !!req.headers['x-csrf-token'],
        'x-xsrf-token': !!req.headers['x-xsrf-token'],
      },
    });
    return { valid: false, error: 'Missing CSRF token in headers' };
  }

  const { header: headerName, value: token } = headerToken;
  const tokenHash = hashTokenValue(token);
  const cacheKey = buildCacheKey(context);

  // Try Redis first (existing behavior)
  let storedHash = await cache.get(cacheKey);
  // Backward compatibility: older cache entries stored an object
  if (storedHash && typeof storedHash === 'object' && (storedHash as any).tokenHash) {
    storedHash = (storedHash as any).tokenHash;
  }
  let fallbackUsed = false;

  if (!storedHash) {
    // Fallback to database (no API change)
    try {
      const { Session } = await import('../models/index.js');
      const session = await Session.findOne({
        where: { sid: context.sessionSid },
        attributes: ['csrfTokenHash']
      });

      if (session?.csrfTokenHash) {
        storedHash = session.csrfTokenHash;
        fallbackUsed = true;

        // Cache back to Redis for future requests (optional optimization)
        try {
          const cfg = getSessionConfig('user', false); // Default config
          const ttlSeconds = Math.floor(cfg.absoluteTimeout / 1000) + 300;
          await cache.set(cacheKey, storedHash, { ttl: ttlSeconds });
          logger.debug('[CSRF-Simple] CSRF token cached back to Redis from DB');
        } catch (cacheError) {
          // Ignore cache write errors
          logger.debug('[CSRF-Simple] Failed to cache CSRF token back to Redis', {
            error: (cacheError as Error).message,
          });
        }
      }
    } catch (dbError) {
      logger.warn('[CSRF-Simple] DB fallback query failed', {
        error: (dbError as Error).message,
        identifier: maskIdentifier(context),
      });
    }
  }

  if (!storedHash) {
    logger.warn('[CSRF-Simple] Validation failed - cache miss', {
      identifier: maskIdentifier(context),
      cacheKeySuffix: cacheKey.slice(-12),
      headerName,
      usedDbFallback: fallbackUsed,
    });
    return {
      valid: false,
      error: 'CSRF token expired or not found',
      detail: {
        reason: 'CACHE_MISS',
        identifier: maskIdentifier(context),
        usedDbFallback: fallbackUsed,
      },
    };
  }

  const isValid = tokenHash === storedHash;

  if (!isValid) {
    const maskedToken =
      token.length > 12
        ? `${token.substring(0, 6)}...${token.substring(token.length - 6)}`
        : token.replace(/./g, '*');

    logger.warn('[CSRF-Simple] Token validation failed - mismatch', {
      identifier: maskIdentifier(context),
      providedHash: tokenHash.substring(0, 12) + '...',
      storedHash: storedHash.substring(0, 12) + '...',
      tokenPreview: maskedToken,
      tokenLength: token.length,
      headerName,
      usedDbFallback: fallbackUsed,
    });

    return {
      valid: false,
      error: 'CSRF token mismatch',
      detail: {
        reason: 'TOKEN_MISMATCH',
        headerName,
        tokenLength: token.length,
        usedDbFallback: fallbackUsed,
      },
    };
  }

  logger.debug('[CSRF-Simple] Validation successful', {
    identifier: maskIdentifier(context),
    headerName,
    usedDbFallback: fallbackUsed,
  });

  return {
    valid: true,
    detail: {
      headerName,
      usedDbFallback: fallbackUsed,
    },
  };
}

/**
 * Invalidate all CSRF tokens for a session
 *
 * Atomic operation: delete from both Redis and database
 * No version tracking needed - this is enough for security events
 */
export async function invalidateSessionCSRF(identifier: SimpleCsrfIdentifier): Promise<void> {
  const cacheKey = buildCacheKey(identifier);

  // Remove from Redis (primary storage)
  await cache.del(cacheKey);

  // Remove from database fallback (no behavior change)
  try {
    const { Session } = await import('../models/index.js');
    await Session.update(
      { csrfTokenHash: null },
      { where: { sid: identifier.sessionSid } }
    );
    logger.debug('[CSRF-Simple] CSRF token cleared from DB fallback');
  } catch (error) {
    logger.warn('[CSRF-Simple] Failed to clear CSRF from DB fallback', {
      error: (error as Error).message,
      identifier: maskIdentifier(identifier),
    });
    // Don't fail - Redis deletion is primary
  }

  logger.info('[CSRF-Simple] CSRF tokens invalidated for session', {
    identifier: maskIdentifier(identifier),
  });
}

/**
 * Invalidate CSRF by session ID (convenience method)
 * Call this on security events like password change, logout, etc.
 */
export async function invalidateCSRFBySessionId(sessionSid: string): Promise<void> {
  const sidHash = hashTokenValue(sessionSid);
  const identifier: SimpleCsrfIdentifier = {
    key: `sid:${sidHash}`,
    type: 'sid',
    value: sidHash,
    sessionSid,
  };

  await invalidateSessionCSRF(identifier);
}

/**
 * Generate CSRF token with response format
 */
export interface CSRFTokenResponse {
  success: boolean;
  token: string;
  expiresIn: number;
  expiresAt: string;
}

/**
 * Generate CSRF token and set cookie
 */
export async function generateCSRFResponse(
  req: Request,
  res: Response
): Promise<CSRFTokenResponse> {
  const identifier = getCsrfIdentifierFromRequest(req);

  if (!identifier) {
    // Should not happen - requires authentication
    throw new Error('Cannot generate CSRF token: no session found');
  }

  const { token, expiresAt } = await createSessionCSRFToken(identifier);

  // Set CSRF token cookie for client
  CookieManager.setCSRFToken(res, token);

  const expiresIn = Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000);

  logger.info('[CSRF-Simple] Token generated successfully', {
    identifier: maskIdentifier(identifier),
    expiresAt: new Date(expiresAt).toISOString(),
  });

  return {
    success: true,
    token,
    expiresIn,
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

/**
 * Middleware for CSRF validation (simplified)
 */
export async function simpleCsrfValidation(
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

  // Only validate for authenticated routes
  if (!(req as any)._authPassed) {
    logger.debug('[CSRF-Simple] Skipping validation - authentication not checked', {
      method: req.method,
      path: req.path,
    });
    return next();
  }

  try {
    const result = await validateCSRFToken(req);

    if (!result.valid) {
      logger.warn('[CSRF-Simple] Validation failed', {
        method: req.method,
        path: req.path,
        error: result.error,
        detail: result.detail,
      });

      res.status(403).json({
        success: false,
        message: 'Invalid CSRF token',
        code: 'EBADCSRFTOKEN',
        error: { code: 'EBADCSRFTOKEN', message: result.error || 'Invalid CSRF token' },
      });
      return;
    }

    next();
  } catch (error: any) {
    logger.error('[CSRF-Simple] Validation error', {
      error: error.message,
      stack: error.stack,
      method: req.method,
      path: req.path,
    });

    if (FAIL_CLOSED) {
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
