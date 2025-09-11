import { rateLimiter } from '../services/rateLimitService.js';
import logger from '../config/logger.js';

/**
 * Rate limiting middleware for different types of requests
 */

export const messageRateLimit = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    const clientIp = req.ip || req.connection.remoteAddress;

    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required'
      });
    }



    // Check if user is blocked
    const blockStatus = await rateLimiter.isBlocked(userId);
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
    const rateLimit = await rateLimiter.checkMessageRateLimit(userId);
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
      'X-RateLimit-Limit': rateLimit.limit,
      'X-RateLimit-Remaining': Math.max(0, rateLimit.limit - rateLimit.current),
      'X-RateLimit-Reset': new Date(rateLimit.resetTime).toISOString()
    });

    next();
  } catch (error) {
    logger.error('Rate limit middleware error:', error);
    // Fail open - allow request if rate limiting fails
    next();
  }
};

export const connectionRateLimit = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    const clientIp = req.ip || req.connection.remoteAddress;

    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required'
      });
    }

    // Check connection rate limit
    const rateLimit = await rateLimiter.checkConnectionRateLimit(userId, clientIp);
    if (!rateLimit.allowed) {
      return res.status(429).json({
        success: false,
        error: 'Too many connection attempts',
        reason: rateLimit.reason,
        resetTime: rateLimit.resetTime
      });
    }

    next();
  } catch (error) {
    logger.error('Connection rate limit middleware error:', error);
    // Fail open - allow request if rate limiting fails
    next();
  }
};

export const generalRateLimit = (type, windowSeconds = 60, maxRequests = 100) => {
  return async (req, res, next) => {
    try {
      const userId = req.user?.id;
      const clientIp = req.ip || req.connection.remoteAddress;
      const identifier = userId || clientIp;

      if (!identifier) {
        return next();
      }

      const now = Date.now();
      const windowStart = Math.floor(now / (windowSeconds * 1000)) * (windowSeconds * 1000);
      
      const key = `rate_limit:${type}:${identifier}:${windowStart}`;
      const current = await rateLimiter.redis.incr(key);
      
      if (current === 1) {
        await rateLimiter.redis.expire(key, windowSeconds);
      }
      
      if (current > maxRequests) {
        return res.status(429).json({
          success: false,
          error: `Rate limit exceeded for ${type}`,
          resetTime: windowStart + (windowSeconds * 1000)
        });
      }

      // Add rate limit info to response headers
      res.set({
        'X-RateLimit-Limit': maxRequests,
        'X-RateLimit-Remaining': Math.max(0, maxRequests - current),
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