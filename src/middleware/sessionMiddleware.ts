import { Request, Response, NextFunction } from 'express';
import session, { SessionOptions } from 'express-session';
import { RedisStore } from 'connect-redis';
import crypto from 'crypto';
import { sessionCache } from '../services/redisCache.js';
import logger from '../config/logger.js';

/**
 * Session middleware configuration using Redis store
 * Replaces in-memory session storage with Redis for enterprise-grade scalability
 */

// Extend Express Request interface to include session properties
declare global {
  namespace Express {
    interface Request {
      session: import('express-session').Session & Partial<import('express-session').SessionData> & {
        userId?: string;
        username?: string;
        loginTime?: number;
        lastActivity?: number;
        isNew?: boolean;
      };
      sessionID: string;
    }
  }
}

// Types
interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
  };
}

interface SessionStats {
  totalSessions: number;
  activeSessions: number;
  averageTTL: number;
  sessionDistribution: {
    expiringSoon: number;
    active: number;
    longLived: number;
  };
  storeType: string;
  connected: boolean;
  error?: string;
}

interface CleanupResult {
  cleaned: number;
  remaining: number;
  errors: number;
  success: boolean;
  message?: string;
  error?: string;
}

// Lazily initialized store and middleware to allow test-time mocking
let redisStore: any | null = null;
let sessionConfig: SessionOptions | null = null;
let sessionMiddlewareInstance: any | null = null;

const initSessionOnce = (): void => {
  if (sessionMiddlewareInstance) return;

  const client = (sessionCache as any).getClient();
  redisStore = new (RedisStore as any)({
    client,
    prefix: 'sess:',
    ttl: parseInt(process.env.SESSION_TTL || '86400'),
    disableTouch: true,
    disableTTL: false,
  });

  // Attach Redis store events safely
  if (redisStore && typeof (redisStore as any).on === 'function') {
    (redisStore as any).on('error', (error: Error) => {
      logger.error('Redis session store error:', error);
    });
    (redisStore as any).on('connect', () => {
      logger.info('Redis session store connected');
    });
    (redisStore as any).on('disconnect', () => {
      logger.warn('Redis session store disconnected');
    });
  }

  sessionConfig = {
    store: redisStore,
    secret: process.env.SESSION_SECRET || process.env.JWT_SECRET || 'fallback-secret-key',
    name: 'sintesa.sid',
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      secure: process.env.NODE_ENV === 'production',
      httpOnly: true,
      maxAge: 24 * 60 * 60 * 1000,
      sameSite: process.env.NODE_ENV === 'production' ? 'strict' : 'lax',
    },
    genid: (): string => crypto.randomBytes(32).toString('hex'),
  };

  sessionMiddlewareInstance = (session as any)(sessionConfig);
};

/**
 * Enhanced session middleware with Redis store and monitoring
 * @param req - Express request object
 * @param res - Express response object
 * @param next - Express next function
 */
const enhancedSessionMiddleware = (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
  // Ensure session is initialized lazily (after tests have setup mocks)
  initSessionOnce();
  // Apply session middleware
  (sessionMiddlewareInstance as any)(req, res, (err?: any) => {
    if (err) {
      logger.error('Session middleware error:', {
        error: err.message,
        stack: err.stack,
        sessionId: req.sessionID,
        userId: req.user?.id,
        path: req.path,
      });
      return next(err);
    }

    // Log session activity for monitoring
    if (req.session && req.sessionID) {
      logger.debug('Session activity:', {
        sessionId: req.sessionID,
        userId: req.session.userId || req.user?.id,
        path: req.path,
        method: req.method,
        isNew: req.session.isNew,
      });
    }

    next();
  });
};

/**
 * Session statistics and monitoring
 * @returns Session store statistics
 */
const getSessionStats = async (): Promise<SessionStats> => {
  try {
    const client = (sessionCache as any).getClient();

    if (client && typeof client.keys === 'function') {
      // Get all session keys
      const sessionKeys = await client.keys('sess:*');
      const totalSessions = sessionKeys.length;

      // Gather TTLs for distribution/averages
      const ttls: number[] = [];
      for (const key of sessionKeys) {
        try {
          const ttl = await client.ttl(key);
          ttls.push(ttl);
        } catch {
          ttls.push(-1);
        }
      }

      const validTtls = ttls.filter((t) => t > 0);
      const activeSessions = validTtls.length;
      const averageTTL = validTtls.length
        ? Math.round(validTtls.reduce((a, b) => a + b, 0) / validTtls.length)
        : 0;

      // Distribution buckets
      const sessionDistribution = {
        expiringSoon: validTtls.filter((t) => t < 600).length, // < 10 minutes
        active: validTtls.filter((t) => t >= 600 && t <= 3600).length, // 10-60 minutes
        longLived: validTtls.filter((t) => t > 3600).length, // > 60 minutes
      };

      return {
        totalSessions,
        activeSessions,
        averageTTL,
        sessionDistribution,
        storeType: 'redis',
        connected: true,
      };
    }

    return {
      totalSessions: 0,
      activeSessions: 0,
      averageTTL: 0,
      sessionDistribution: { expiringSoon: 0, active: 0, longLived: 0 },
      storeType: 'fallback',
      connected: false,
    };
  } catch (error: any) {
    logger.error('Error getting session stats:', error);
    return {
      error: error.message,
      totalSessions: 0,
      activeSessions: 0,
      averageTTL: 0,
      sessionDistribution: { expiringSoon: 0, active: 0, longLived: 0 },
      storeType: 'error',
      connected: false,
    };
  }
};

/**
 * Clean up expired sessions manually
 * @returns Cleanup result
 */
const cleanupExpiredSessions = async (): Promise<CleanupResult> => {
  try {
    const client = (sessionCache as any).getClient();

    if (client && typeof client.keys === 'function') {
      const sessionKeys = await client.keys('sess:*');
      let cleaned = 0;
      let errors = 0;

      for (const key of sessionKeys) {
        try {
          const ttl = await client.ttl(key);
          if (ttl === -2) {
            // Key expired
            await client.del(key);
            cleaned++;
          }
        } catch (e) {
          errors++;
          logger.error('Error cleaning session key:', e);
        }
      }

      logger.info(`Session cleanup completed: ${cleaned} sessions processed`);
      return {
        cleaned,
        remaining: Math.max(0, sessionKeys.length - cleaned),
        errors,
        success: errors === 0,
      };
    }

    return {
      cleaned: 0,
      remaining: 0,
      errors: 0,
      success: false,
      message: 'Redis client not available',
    };
  } catch (error: any) {
    logger.error('Error cleaning up sessions:', error);
    return {
      cleaned: 0,
      remaining: 0,
      errors: 1,
      success: false,
      error: error.message,
    };
  }
};

// Note: Event handlers are registered during initialization in initSessionOnce()

export {
  enhancedSessionMiddleware,
  enhancedSessionMiddleware as sessionMiddleware,
  sessionConfig,
  redisStore,
  getSessionStats,
  cleanupExpiredSessions,
};

export default enhancedSessionMiddleware;