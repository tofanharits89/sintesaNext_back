/**
 * Unified CSRF Implementation
 * 
 * Fixes CSRF token synchronization issues between frontend and backend
 * by providing consistent token generation and validation logic
 */

import crypto from 'crypto';
import { Request, Response } from 'express';
import { sessionCache } from '../services/redisCache.js';
import logger from '../config/logger.js';

/**
 * Generate a secure CSRF token
 */
export function generateCSRFToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Create a CSRF token for a specific session
 */
export async function createSessionCSRFToken(sessionId: string, userId?: string): Promise<string> {
  const token = generateCSRFToken();
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  
  // Store in Redis with TTL
  const cacheKey = `csrf:${sessionId}:${userId || 'anonymous'}`;
  const client = sessionCache.getClient();
  if (client) {
    await client.setex(cacheKey, 8 * 60 * 60, tokenHash); // 8 hours
  } else {
    // Fallback to regular set if Redis client not available
    await sessionCache.set(cacheKey, tokenHash, 8 * 60 * 60);
  }
  
  logger.debug(`[CSRF] Created token for session ${sessionId}`, {
    sessionId: sessionId.substring(0, 8) + '...',
    hasUserId: !!userId,
    tokenHash: tokenHash.substring(0, 12) + '...'
  });
  
  return token;
}

/**
 * Validate CSRF token from request
 */
export async function validateCSRFToken(
  req: Request,
  options: { userId?: string; sessionId?: string } = {}
): Promise<{ valid: boolean; error?: string }> {
  const token = req.headers['x-csrf-token'] as string || 
                req.headers['X-CSRF-Token'] as string ||
                req.headers['X-XSRF-TOKEN'] as string;
  
  if (!token) {
    return { valid: false, error: 'Missing CSRF token in headers' };
  }
  
  // Get session identifier
  const sessionId = options.sessionId || req.sessionID || '';
  const userId = options.userId || (req as any).user?.id;
  
  if (!sessionId) {
    return { valid: false, error: 'No session found for CSRF validation' };
  }
  
  // Check cache for valid token
  const cacheKey = `csrf:${sessionId}:${userId || 'anonymous'}`;
  const client = sessionCache.getClient();
  const storedHash = client ? await client.get(cacheKey) : await sessionCache.get(cacheKey);
  
  if (!storedHash) {
    logger.warn(`[CSRF] No stored token for session`, {
      sessionId: sessionId.substring(0, 8) + '...',
      hasUserId: !!userId
    });
    return { valid: false, error: 'CSRF token expired or not found' };
  }
  
  // Validate token
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const isValid = tokenHash === storedHash;
  
  if (!isValid) {
    logger.warn(`[CSRF] Token validation failed`, {
      sessionId: sessionId.substring(0, 8) + '...',
      providedHash: tokenHash.substring(0, 12) + '...',
      storedHash: storedHash.substring(0, 12) + '...'
    });
  }
  
  return { valid: isValid };
}

/**
 * Clear CSRF tokens for a session
 */
export async function clearSessionCSRF(sessionId: string, userId?: string): Promise<void> {
  const cacheKey = `csrf:${sessionId}:${userId || 'anonymous'}`;
  const client = sessionCache.getClient();
  if (client) {
    await client.del(cacheKey);
  } else {
    await sessionCache.del(cacheKey);
  }
  
  logger.debug(`[CSRF] Cleared token for session`, {
    sessionId: sessionId.substring(0, 8) + '...',
    hasUserId: !!userId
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
  options: { userId?: string } = {}
): Promise<CSRFTokenResponse> {
  const sessionId = req.sessionID || '';
  const userId = options.userId || (req as any).user?.id;
  
  const token = await createSessionCSRFToken(sessionId, userId);
  const expiresIn = 8 * 60 * 60; // 8 hours in seconds
  
  // Set XSRF-TOKEN cookie for frontend compatibility
  const { getCSRFTokenCookieOptions } = await import('../config/cookies.js');
  res.cookie('XSRF-TOKEN', token, getCSRFTokenCookieOptions());
  
  // Also set a modern cookie with consistent naming
  res.cookie('csrf-token', token, {
    ...getCSRFTokenCookieOptions(),
    httpOnly: false // Allow client access
  });
  
  logger.info(`[CSRF] Token generated successfully`, {
    sessionId: sessionId.substring(0, 8) + '...',
    hasUserId: !!userId,
    expiresIn
  });
  
  return {
    success: true,
    token,
    expiresIn
  };
}