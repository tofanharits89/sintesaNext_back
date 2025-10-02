/**
 * IP Blocking Middleware
 * 
 * Blocks IPs that repeatedly violate rate limits or show suspicious behavior
 */

import { Request, Response, NextFunction } from 'express';
import { sessionCache } from '../services/redisCache.js';
import logger from '../config/logger.js';

const BLOCK_DURATION = 60 * 60 * 1000; // 1 hour in milliseconds
const MAX_VIOLATIONS = 10; // Block after 10 violations
const VIOLATION_WINDOW = 3600; // 1 hour in seconds

interface BlockInfo {
  blocked: boolean;
  reason?: string;
  expiresAt?: number;
  violations?: number;
}

/**
 * Get client IP address from request
 */
function getClientIP(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

/**
 * Check if IP is blocked
 */
export async function checkIPBlock(req: Request, res: Response, next: NextFunction): Promise<void | Response> {
  try {
    const ip = getClientIP(req);
    const blockKey = `ip:block:${ip}`;
    
    // Check if IP is blocked
    const blocked = await sessionCache.get(blockKey);
    if (blocked) {
      // Get TTL from Redis client
      const client = sessionCache.getClient();
      let ttl = 3600; // Default 1 hour
      if (client) {
        try {
          ttl = await client.ttl(blockKey);
        } catch (e) {
          logger.debug('[IP Blocker] Could not get TTL, using default');
        }
      }
      const expiresAt = Date.now() + (ttl * 1000);
      
      logger.warn(`[IP Blocker] Blocked IP attempted access: ${ip}`, {
        path: req.path,
        method: req.method,
        expiresIn: ttl
      });
      
      return res.status(403).json({
        success: false,
        error: 'Access temporarily blocked due to suspicious activity',
        code: 'IP_BLOCKED',
        expiresAt,
        expiresIn: ttl
      });
    }
    
    next();
  } catch (error) {
    logger.error('[IP Blocker] Error checking IP block:', error);
    // Fail open - allow request if check fails
    next();
  }
}

/**
 * Record a rate limit violation for an IP
 */
export async function recordViolation(ip: string, reason: string = 'rate_limit'): Promise<void> {
  try {
    const violationKey = `ip:violations:${ip}`;
    const blockKey = `ip:block:${ip}`;
    const client = sessionCache.getClient();
    
    if (!client) {
      logger.warn('[IP Blocker] Redis client not available, skipping violation recording');
      return;
    }
    
    // Increment violation count using Redis client
    const violations = await client.incr(violationKey);
    
    // Set expiry on first violation
    if (violations === 1) {
      await client.expire(violationKey, VIOLATION_WINDOW);
    }
    
    logger.warn(`[IP Blocker] Violation recorded for ${ip}`, {
      violations,
      reason,
      threshold: MAX_VIOLATIONS
    });
    
    // Block IP if threshold exceeded
    if (violations >= MAX_VIOLATIONS) {
      await sessionCache.set(blockKey, reason, BLOCK_DURATION / 1000);
      
      logger.error(`[IP Blocker] IP blocked: ${ip}`, {
        violations,
        reason,
        duration: BLOCK_DURATION / 1000
      });
      
      // Reset violation counter after blocking
      await sessionCache.del(violationKey);
    }
  } catch (error) {
    logger.error('[IP Blocker] Error recording violation:', error);
  }
}

/**
 * Get block status for an IP
 */
export async function getBlockStatus(ip: string): Promise<BlockInfo> {
  try {
    const blockKey = `ip:block:${ip}`;
    const violationKey = `ip:violations:${ip}`;
    const client = sessionCache.getClient();
    
    const [blocked, violations] = await Promise.all([
      sessionCache.get(blockKey),
      sessionCache.get(violationKey)
    ]);
    
    if (blocked && client) {
      let ttl = 3600; // Default 1 hour
      try {
        ttl = await client.ttl(blockKey);
      } catch (e) {
        logger.debug('[IP Blocker] Could not get TTL, using default');
      }
      return {
        blocked: true,
        reason: blocked,
        expiresAt: Date.now() + (ttl * 1000),
        violations: parseInt(violations || '0')
      };
    }
    
    return {
      blocked: false,
      violations: parseInt(violations || '0')
    };
  } catch (error) {
    logger.error('[IP Blocker] Error getting block status:', error);
    return { blocked: false };
  }
}

/**
 * Manually unblock an IP (for admin use)
 */
export async function unblockIP(ip: string): Promise<boolean> {
  try {
    const blockKey = `ip:block:${ip}`;
    const violationKey = `ip:violations:${ip}`;
    
    await Promise.all([
      sessionCache.del(blockKey),
      sessionCache.del(violationKey)
    ]);
    
    logger.info(`[IP Blocker] IP unblocked: ${ip}`);
    return true;
  } catch (error) {
    logger.error('[IP Blocker] Error unblocking IP:', error);
    return false;
  }
}

/**
 * Middleware to record violations on rate limit errors
 */
export function recordViolationOnError(err: any, req: Request, res: Response, next: NextFunction): void {
  if (err.status === 429 || err.statusCode === 429) {
    const ip = getClientIP(req);
    recordViolation(ip, 'rate_limit_exceeded').catch(error => {
      logger.error('[IP Blocker] Failed to record violation:', error);
    });
  }
  next(err);
}

export default {
  checkIPBlock,
  recordViolation,
  getBlockStatus,
  unblockIP,
  recordViolationOnError
};
