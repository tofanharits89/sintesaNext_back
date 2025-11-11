import { Request, Response, NextFunction } from 'express';
import { rateLimiter } from '../services/rate-limiting/rateLimitService.js';
import logger from '../config/logger.js';

// Type definitions
interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    username?: string;
  };
}

interface BlockStatus {
  blocked: boolean;
  reason?: string;
  expiresAt?: number;
  expiresIn?: number;
  count?: number;
}

interface RateLimit {
  allowed: boolean;
  current?: number;
  limit?: number;
  resetTime?: number;
  reason?: string;
}

interface ConnectionRateLimit {
  allowed: boolean;
  reason?: string;
  resetTime?: number;
}

/**
 * Rate limiting middleware for different types of requests
 */

/**
 * Message rate limiting middleware
 * Checks if user can send messages based on rate limits and block status
 */
export const messageRateLimit = async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void | Response> => {
  try {
    const userId = req.user?.id;
    const clientIp = req.ip || (req as any).connection?.remoteAddress;

    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required'
      });
    }

    // Check if user is blocked
    const blockStatus: BlockStatus = await rateLimiter.isBlocked(userId);
    if (blockStatus.blocked) {
      logger.warn(`[Rate Limit] User ${userId} is blocked:`, blockStatus.reason);
      return res.status(429).json({
        success: false,
        error: 'You are temporarily blocked from sending messages',
        blockReason: blockStatus.reason,
        expiresAt: blockStatus.expiresAt,
        expiresIn: blockStatus.expiresIn
      });
    }

    // Check message rate limit
    const rateLimit: RateLimit = await rateLimiter.checkMessageRateLimit(userId);
    if (!rateLimit.allowed) {
      logger.warn(`[Rate Limit] User ${userId} exceeded rate limit: ${rateLimit.current}/${rateLimit.limit}`);
      return res.status(429).json({
        success: false,
        error: 'Rate limit exceeded',
        resetTime: rateLimit.resetTime,
        current: rateLimit.current,
        limit: rateLimit.limit
      });
    }

    // Add rate limit info to response headers
    res.set({
      'X-RateLimit-Limit': String(rateLimit.limit ?? 0),
      'X-RateLimit-Remaining': String(Math.max(0, (rateLimit.limit ?? 0) - (rateLimit.current ?? 0))),
      'X-RateLimit-Reset': rateLimit.resetTime ? new Date(rateLimit.resetTime).toISOString() : ''
    });

    next();
  } catch (error) {
    logger.error('Rate limit middleware error:', error);
    // Fail open - allow request if rate limiting fails
    next();
  }
};

/**
 * Connection rate limiting middleware
 * Limits the number of connections per user and IP
 */
export const connectionRateLimit = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void | Response> => {
  try {
    const userId = req.user?.id;
    const ip = req.ip || req.connection.remoteAddress || 'unknown';

    if (!userId) {
      return next();
    }

    // Check if user is blocked first
    const blockStatus: BlockStatus = await rateLimiter.isBlocked(userId);
    if (blockStatus.blocked) {
      res.set({
        'X-RateLimit-Blocked': 'true',
        'X-RateLimit-Block-Reason': blockStatus.reason || 'unknown',
        'X-RateLimit-Reset': blockStatus.expiresAt?.toString() || '0'
      });

      return res.status(429).json({
        success: false,
        message: 'Connection blocked due to rate limiting',
        error: 'RATE_LIMIT_BLOCKED',
        details: {
          reason: blockStatus.reason,
          expiresIn: blockStatus.expiresIn,
          expiresAt: blockStatus.expiresAt
        }
      });
    }

    // Check connection rate limit
    const rateLimit: ConnectionRateLimit = await rateLimiter.checkConnectionRateLimit(userId, ip);
    
    if (!rateLimit.allowed) {
      res.set({
        'X-RateLimit-Reset': rateLimit.resetTime?.toString() || '0'
      });

      return res.status(429).json({
        success: false,
        message: 'Too many connections',
        error: 'RATE_LIMIT_EXCEEDED',
        details: {
          type: 'connections',
          resetTime: rateLimit.resetTime,
          reason: rateLimit.reason
        }
      });
    }

    next();
  } catch (error) {
    logger.error('Connection rate limit middleware error:', error);
    // Fail open - allow the request to proceed
    next();
  }
};

/**
 * General rate limiting middleware factory
 * Creates a rate limiting middleware for any type of request
 * @param type - Type identifier for the rate limit
 * @param windowSeconds - Time window in seconds
 * @param maxRequests - Maximum requests allowed in the window
 * @returns Express middleware function
 */
export const generalRateLimit = (type: string, windowSeconds: number = 60, maxRequests: number = 100) => {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void | Response> => {
    try {
      const userId = req.user?.id;
      const clientIp = req.ip || (req as any).connection?.remoteAddress;
      
      // For auth endpoints, use a combination of IP + username from body to allow multiple users from same IP
      // This prevents rate limit sharing when multiple users are behind NAT
      let identifier = userId || clientIp;
      if (type.startsWith('auth-') && !userId && req.body?.username) {
        identifier = `${clientIp}:${req.body.username}`;
      }

      if (!identifier) {
        return next();
      }

      const now = Date.now();
      const windowStart = Math.floor(now / (windowSeconds * 1000)) * (windowSeconds * 1000);
      
      const key = `rate_limit:${type}:${identifier}:${windowStart}`;
      const current = await rateLimiter.client!.incr(key);
      
      if (current === 1) {
        await rateLimiter.client!.expire(key, windowSeconds);
      }
      
      if (current > maxRequests) {
        // Log rate limit violation
        logger.warn(`[Rate Limit] ${type} limit exceeded`, {
          identifier: userId ? `user:${userId}` : (identifier.includes(':') ? `ip+user:${identifier}` : `ip:${clientIp}`),
          current,
          limit: maxRequests,
          type
        });
        
        // Record violation for IP-based blocking (for auth endpoints)
        if (type.startsWith('auth-') && clientIp) {
          // Import dynamically to avoid circular dependency
          const { recordViolation } = await import('./ipBlocker.js');
          await recordViolation(clientIp, `rate_limit_${type}`);
        }
        
        return res.status(429).json({
          success: false,
          error: `Rate limit exceeded for ${type}`,
          resetTime: windowStart + (windowSeconds * 1000),
          retryAfter: Math.ceil((windowStart + (windowSeconds * 1000) - now) / 1000)
        });
      }

      // Add rate limit info to response headers
      res.set({
        'X-RateLimit-Limit': maxRequests.toString(),
        'X-RateLimit-Remaining': Math.max(0, maxRequests - current).toString(),
        'X-RateLimit-Reset': new Date(windowStart + (windowSeconds * 1000)).toISOString()
      });

      next();
    } catch (error) {
      logger.error(`${type} rate limit middleware error:`, error);
      // Fail open - allow request if rate limiting fails
      next();
    }
  };
};