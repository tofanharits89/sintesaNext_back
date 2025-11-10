/**
 * Unified CSRF Implementation
 * 
 * Fixes CSRF token synchronization issues between frontend and backend
 * by providing consistent token generation and validation logic
 */

import crypto from 'crypto';
import { Request, Response } from 'express';
import { cache } from '../services/cache.js';
import logger from '../config/logger.js';
import { COOKIE_NAMES, CookieManager } from '../config/cookies.js';
import { getSessionConfig } from '../config/sessionConfig.js';
import { getSessionBySid } from '../services/sessionStore.js';

// Default CSRF TTL (8 hours) - will be adjusted based on session config
const DEFAULT_CSRF_TOKEN_TTL_SECONDS = 8 * 60 * 60;

export interface CsrfIdentifier {
  key: string;
  type: 'token' | 'sid';
  value: string;
  sessionSid?: string;
  sessionVersion?: number;
}

/**
 * Generate a secure CSRF token
 */
export function generateCSRFToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

function hashTokenValue(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function buildCacheKey(identifier: CsrfIdentifier): string {
  return `csrf:${identifier.key}`;
}

function maskIdentifier(identifier: CsrfIdentifier): string {
  return `${identifier.type}:${identifier.value.substring(0, 8)}...`;
}

function getTokenIdentifierFromHash(tokenHash: string): CsrfIdentifier {
  return {
    key: `token:${tokenHash}`,
    type: 'token',
    value: tokenHash,
  };
}

function getAnonymousIdentifierFromValue(sessionId: string): CsrfIdentifier {
  return {
    key: `sid:${sessionId}`,
    type: 'sid',
    value: sessionId,
  };
}

function getTokenIdentifierFromRequest(req: Request): CsrfIdentifier | null {
  // New model: bind CSRF to session id (sid) cookie
  const sid = req.cookies?.[COOKIE_NAMES.SID];
  if (!sid || typeof sid !== 'string') return null;
  const sidHash = hashTokenValue(sid);

  // Try to get the session to include the version
  const sessionVersion = (req as any).sessionVersion;
  const versionSuffix = sessionVersion ? `:v${sessionVersion}` : '';

  return {
    key: `sid:${sidHash}${versionSuffix}`,
    type: 'sid',
    value: sidHash,
    sessionSid: sid,
    sessionVersion,
  };
}

function getAnonymousIdentifierFromRequest(req: Request): CsrfIdentifier | null {
  const sid = req.cookies?.[COOKIE_NAMES.CSRF_SESSION];
  if (!sid || typeof sid !== 'string') {
    return null;
  }

  return getAnonymousIdentifierFromValue(sid);
}

function ensureAnonymousIdentifier(req: Request, res: Response): CsrfIdentifier {
  const existing = getAnonymousIdentifierFromRequest(req);
  if (existing) {
    return existing;
  }

  const sessionId = crypto.randomBytes(16).toString('hex');
  CookieManager.setCSRFSession(res, sessionId);
  return getAnonymousIdentifierFromValue(sessionId);
}

export function resolveIdentifierForValidation(req: Request): CsrfIdentifier | null {
  return getTokenIdentifierFromRequest(req) || getAnonymousIdentifierFromRequest(req);
}

export function ensureIdentifierForResponse(req: Request, res: Response): CsrfIdentifier {
  return getTokenIdentifierFromRequest(req) || ensureAnonymousIdentifier(req, res);
}

export function createTokenIdentifier(tokenHash: string): CsrfIdentifier {
  return getTokenIdentifierFromHash(tokenHash);
}

export function createAnonymousIdentifier(sessionId: string): CsrfIdentifier {
  return getAnonymousIdentifierFromValue(sessionId);
}

/**
 * Create a CSRF token for a specific identifier
 */
export async function createSessionCSRFToken(identifier: CsrfIdentifier): Promise<string> {
  const token = generateCSRFToken();
  const tokenHash = hashTokenValue(token);

  // Calculate adaptive CSRF TTL based on session configuration
  let csrfTtlSeconds = DEFAULT_CSRF_TOKEN_TTL_SECONDS;

  // If identifier is for a session (sid), try to match session TTL
  if (identifier.type === 'sid' && identifier.sessionSid) {
    try {
      // Get session to determine actual TTL and version
      const session = await getSessionBySid(identifier.sessionSid);
      if (session) {
        const cfg = getSessionConfig(session.role, session.rememberMe);
        // CSRF should expire when session expires (with small buffer)
        csrfTtlSeconds = Math.floor(cfg.absoluteTimeout / 1000) + 300; // +5 min buffer

        // Update the identifier with the current session version
        if (session.csrfTokenVersion !== identifier.sessionVersion) {
          identifier.sessionVersion = session.csrfTokenVersion;
          const sidHash = hashTokenValue(identifier.sessionSid);
          identifier.key = `sid:${sidHash}:v${session.csrfTokenVersion}`;
          logger.debug('[CSRF] Updated identifier with session version', {
            newVersion: session.csrfTokenVersion,
          });
        }

        logger.debug('[CSRF] Calculated TTL based on session config', {
          role: session.role,
          rememberMe: session.rememberMe,
          sessionTimeout: cfg.absoluteTimeout / (60 * 60),
          csrfTtlHours: csrfTtlSeconds / (60 * 60),
          version: session.csrfTokenVersion,
        });
      }
    } catch (error) {
      logger.warn('[CSRF] Failed to determine session config, using default TTL', { error: (error as Error).message });
      // Fall back to default TTL (8 hours - matches max session)
    }
  }

  const cacheKey = buildCacheKey(identifier);
  await cache.set(cacheKey, tokenHash, { ttl: csrfTtlSeconds });

  logger.debug('[CSRF] Created token', {
    identifier: maskIdentifier(identifier),
    tokenHash: tokenHash.substring(0, 12) + '...',
    ttlHours: csrfTtlSeconds / (60 * 60),
    version: identifier.sessionVersion || 'none',
  });

  return token;
}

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

/**
 * Validate CSRF token from request
 */
export async function validateCSRFToken(
  req: Request,
  identifier: CsrfIdentifier | null = null,
): Promise<{ valid: boolean; error?: string; detail?: Record<string, any> }> {
  const context = identifier || resolveIdentifierForValidation(req);
  const forwardedInfo = {
    hash: typeof req.headers['x-csrf-token-hash'] === 'string'
      ? String(req.headers['x-csrf-token-hash']).substring(0, 12) + '...'
      : undefined,
    length: typeof req.headers['x-csrf-token-len'] === 'string'
      ? Number(req.headers['x-csrf-token-len'])
      : undefined,
    source: typeof req.headers['x-csrf-token-source'] === 'string'
      ? req.headers['x-csrf-token-source']
      : undefined,
  };

  if (!context) {
    logger.warn('[CSRF] Validation failed - missing identifier', {
      path: req.path,
      method: req.method,
      forwarded: forwardedInfo,
    });
    return { valid: false, error: 'Missing CSRF session identifier' };
  }

  const headerToken = getRequestHeaderToken(req);
  if (!headerToken) {
    logger.warn('[CSRF] Validation failed - no token header', {
      identifier: maskIdentifier(context),
      headersPresent: {
        'x-csrf-token': !!req.headers['x-csrf-token'],
        'x-xsrf-token': !!req.headers['x-xsrf-token'],
        'x-xsrf-token-upper': !!req.headers['X-XSRF-TOKEN'],
      },
      forwarded: forwardedInfo,
    });
    return { valid: false, error: 'Missing CSRF token in headers' };
  }

  const { header: headerName, value: token } = headerToken;
  const cacheKey = buildCacheKey(context);
  const storedHash = await cache.get(cacheKey);

  if (!storedHash) {
    logger.warn('[CSRF] Validation failed - cache miss', {
      identifier: maskIdentifier(context),
      cacheKeySuffix: cacheKey.slice(-12),
      headerName,
      forwarded: forwardedInfo,
    });
    return {
      valid: false,
      error: 'CSRF token expired or not found',
      detail: {
        reason: 'CACHE_MISS',
        identifier: maskIdentifier(context),
        forwarded: forwardedInfo,
      },
    };
  }

  const tokenHash = hashTokenValue(token);
  const isValid = tokenHash === storedHash;

  if (!isValid) {
    const maskedToken =
      token.length > 12
        ? `${token.substring(0, 6)}...${token.substring(token.length - 6)}`
        : token.replace(/./g, '*');
    logger.warn('[CSRF] Token validation failed - mismatch', {
      identifier: maskIdentifier(context),
      providedHash: tokenHash.substring(0, 12) + '...',
      storedHash: storedHash.substring(0, 12) + '...',
      tokenPreview: maskedToken,
      tokenLength: token.length,
      headerName,
      forwarded: forwardedInfo,
    });
    return {
      valid: false,
      error: 'CSRF token mismatch',
      detail: {
        reason: 'TOKEN_MISMATCH',
        headerName,
        tokenLength: token.length,
        forwarded: forwardedInfo,
      },
    };
  }

  return {
    valid: true,
    detail: {
      headerName,
      forwarded: forwardedInfo,
    },
  };
}

/**
 * Clear CSRF tokens for an identifier
 */
export async function clearSessionCSRF(identifier: CsrfIdentifier): Promise<void> {
  const cacheKey = buildCacheKey(identifier);
  await cache.del(cacheKey);

  logger.debug('[CSRF] Cleared token for identifier', {
    identifier: maskIdentifier(identifier),
  });
}

/**
 * CSRF token generation endpoint response
 */
export interface CSRFTokenResponse {
  success: boolean;
  token: string;
  expiresIn: number;
}

/**
 * Generate CSRF token with proper response format
 */
export async function generateCSRFResponse(
  req: Request,
  res: Response,
): Promise<CSRFTokenResponse> {
  const identifier = ensureIdentifierForResponse(req, res);

  const token = await createSessionCSRFToken(identifier);
  const expiresIn = DEFAULT_CSRF_TOKEN_TTL_SECONDS;

  CookieManager.setCSRFToken(res, token);

  logger.info('[CSRF] Token generated successfully', {
    identifier: maskIdentifier(identifier),
    expiresIn,
  });

  return {
    success: true,
    token,
    expiresIn,
  };
}
