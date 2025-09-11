import session from 'express-session';
import { RedisStore } from 'connect-redis';
import crypto from 'crypto';
import { sessionCache } from '../services/redisCache.js';
import logger from '../config/logger.js';

/**
 * Session middleware configuration using Redis store
 * Replaces in-memory session storage with Redis for enterprise-grade scalability
 */

// Get Redis client from sessionCache
const redisClient = sessionCache.getClient();

// Configure Redis store
const redisStore = new RedisStore({
  client: redisClient,
  prefix: 'sess:', // Session key prefix in Redis
  ttl: parseInt(process.env.SESSION_TTL) || 86400, // 24 hours in seconds
  disableTouch: false, // Disable session touch to prevent errors
  disableTTL: false, // Enable TTL for automatic cleanup
});

// Session configuration
const sessionConfig = {
  store: redisStore,
  secret: process.env.SESSION_SECRET || process.env.JWT_SECRET || 'fallback-secret-key',
  name: 'sintesa.sid', // Session cookie name
  resave: false, // Don't save session if unmodified
  saveUninitialized: false, // Don't create session until something stored
  rolling: true, // Reset expiration on activity
  cookie: {
    secure: process.env.NODE_ENV === 'production', // HTTPS only in production
    httpOnly: true, // Prevent XSS attacks
    maxAge: 24 * 60 * 60 * 1000, // 24 hours in milliseconds
    sameSite: process.env.NODE_ENV === 'production' ? 'strict' : 'lax',
  },
  // Custom session ID generator for better security
  genid: () => {
    return crypto.randomBytes(32).toString('hex');
  },
};

// Create session middleware
const sessionMiddleware = session(sessionConfig);

/**
 * Enhanced session middleware with Redis store and monitoring
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
const enhancedSessionMiddleware = (req, res, next) => {
  // Apply session middleware
  sessionMiddleware(req, res, (err) => {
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
 * @returns {Object} Session store statistics
 */
const getSessionStats = async () => {
  try {
    const redisClient = sessionCache.getClient();
    
    if (redisClient && typeof redisClient.keys === 'function') {
      // Get all session keys
      const sessionKeys = await redisClient.keys('sess:*');
      const totalSessions = sessionKeys.length;
      
      // Get Redis memory usage for sessions
      const info = await redisClient.info('memory');
      const memoryUsage = info.match(/used_memory:(\d+)/);
      const usedMemory = memoryUsage ? parseInt(memoryUsage[1]) : 0;
      
      return {
        totalSessions,
        usedMemory,
        sessionKeys: sessionKeys.slice(0, 10), // Sample of session keys
        storeType: 'redis',
        connected: true,
      };
    }
    
    return {
      totalSessions: 0,
      usedMemory: 0,
      sessionKeys: [],
      storeType: 'fallback',
      connected: false,
    };
  } catch (error) {
    logger.error('Error getting session stats:', error);
    return {
      error: error.message,
      totalSessions: 0,
      usedMemory: 0,
      sessionKeys: [],
      storeType: 'error',
      connected: false,
    };
  }
};

/**
 * Clean up expired sessions manually
 * @returns {Object} Cleanup result
 */
const cleanupExpiredSessions = async () => {
  try {
    const redisClient = sessionCache.getClient();
    
    if (redisClient && typeof redisClient.keys === 'function') {
      const sessionKeys = await redisClient.keys('sess:*');
      let cleanedCount = 0;
      
      for (const key of sessionKeys) {
        const ttl = await redisClient.ttl(key);
        if (ttl === -1) {
          // Key exists but has no expiration, set TTL
          await redisClient.expire(key, 24 * 60 * 60); // 24 hours
          cleanedCount++;
        }
      }
      
      logger.info(`Session cleanup completed: ${cleanedCount} sessions processed`);
      return {
        success: true,
        processedSessions: cleanedCount,
        totalSessions: sessionKeys.length,
      };
    }
    
    return {
      success: false,
      message: 'Redis client not available',
      processedSessions: 0,
      totalSessions: 0,
    };
  } catch (error) {
    logger.error('Error cleaning up sessions:', error);
    return {
      success: false,
      error: error.message,
      processedSessions: 0,
      totalSessions: 0,
    };
  }
};

// Handle Redis store events
redisStore.on('error', (error) => {
  logger.error('Redis session store error:', error);
});

redisStore.on('connect', () => {
  logger.info('Redis session store connected');
});

redisStore.on('disconnect', () => {
  logger.warn('Redis session store disconnected');
});

export {
  enhancedSessionMiddleware as sessionMiddleware,
  sessionConfig,
  redisStore,
  getSessionStats,
  cleanupExpiredSessions,
};

export default enhancedSessionMiddleware;