import { jest } from '@jest/globals';
import session from 'express-session';
import { RedisStore } from 'connect-redis';
import express from 'express';
import request from 'supertest';
import { sessionCache } from '../../services/redisCache.js';
import { enhancedSessionMiddleware, getSessionStats, cleanupExpiredSessions } from '../sessionMiddleware.js';
import logger from '../../config/logger.js';

// Mock dependencies
jest.mock('express-session');
jest.mock('connect-redis');
jest.mock('../../services/redisCache.js');
jest.mock('../../config/logger.js');

describe('Session Middleware', () => {
  let app;
  let mockRedisClient;
  let mockRedisStore;
  let mockSessionMiddleware;

  beforeEach(() => {
    jest.clearAllMocks();
    
    // Mock Redis client
    mockRedisClient = {
      keys: jest.fn().mockResolvedValue([]),
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue('OK'),
      del: jest.fn().mockResolvedValue(1),
      ttl: jest.fn().mockResolvedValue(-1),
      expire: jest.fn().mockResolvedValue(1),
      on: jest.fn(),
      quit: jest.fn().mockResolvedValue('OK')
    };
    
    // Mock Redis store
    mockRedisStore = {
      get: jest.fn(),
      set: jest.fn(),
      destroy: jest.fn(),
      touch: jest.fn(),
      on: jest.fn()
    };
    
    // Mock session middleware
    mockSessionMiddleware = jest.fn((req, res, next) => {
      req.session = {
        id: 'test-session-id',
        userId: 'user123',
        save: jest.fn((callback) => callback && callback()),
        destroy: jest.fn((callback) => callback && callback()),
        reload: jest.fn((callback) => callback && callback()),
        regenerate: jest.fn((callback) => callback && callback())
      };
      next();
    });
    
    // Setup mocks
    sessionCache.getClient.mockReturnValue(mockRedisClient);
    RedisStore.mockImplementation(() => mockRedisStore);
    session.mockReturnValue(mockSessionMiddleware);
    
    // Create Express app for testing
    app = express();
    app.use(express.json());
    app.use(enhancedSessionMiddleware);
    
    // Test routes
    app.get('/test', (req, res) => {
      res.json({ 
        sessionId: req.session.id,
        userId: req.session.userId,
        authenticated: !!req.session.userId
      });
    });
    
    app.post('/login', (req, res) => {
      req.session.userId = req.body.userId;
      req.session.loginTime = Date.now();
      res.json({ success: true, sessionId: req.session.id });
    });
    
    app.post('/logout', (req, res) => {
      req.session.destroy((err) => {
        if (err) {
          return res.status(500).json({ error: 'Logout failed' });
        }
        res.json({ success: true });
      });
    });
  });

  describe('Session Configuration', () => {
    it('should configure session with Redis store', () => {
      expect(RedisStore).toHaveBeenCalledWith({
        client: mockRedisClient,
        prefix: 'sess:',
        ttl: expect.any(Number),
        disableTouch: true
      });
    });
    
    it('should configure session with correct options', () => {
      expect(session).toHaveBeenCalledWith({
        store: mockRedisStore,
        secret: expect.any(String),
        resave: false,
        saveUninitialized: false,
        rolling: true,
        cookie: expect.objectContaining({
          secure: false,
          httpOnly: true,
          maxAge: expect.any(Number),
          sameSite: 'lax'
        }),
        genid: expect.any(Function)
      });
    });
    
    it('should generate unique session IDs', () => {
      const sessionConfig = session.mock.calls[0][0];
      const id1 = sessionConfig.genid();
      const id2 = sessionConfig.genid();
      
      expect(id1).toHaveLength(64); // 32 bytes * 2 (hex)
      expect(id2).toHaveLength(64);
      expect(id1).not.toBe(id2);
    });
  });

  describe('Session Operations', () => {
    it('should create session for new requests', async () => {
      const response = await request(app)
        .get('/test')
        .expect(200);
      
      expect(response.body).toHaveProperty('sessionId');
      expect(response.body.authenticated).toBe(false);
    });
    
    it('should handle user login and session creation', async () => {
      const response = await request(app)
        .post('/login')
        .send({ userId: 'user123' })
        .expect(200);
      
      expect(response.body.success).toBe(true);
      expect(response.body).toHaveProperty('sessionId');
    });
    
    it('should handle user logout and session destruction', async () => {
      const response = await request(app)
        .post('/logout')
        .expect(200);
      
      expect(response.body.success).toBe(true);
    });
    
    it('should maintain session across requests', async () => {
      const agent = request.agent(app);
      
      // Login
      const loginResponse = await agent
        .post('/login')
        .send({ userId: 'user456' })
        .expect(200);
      
      // Check session persists
      const testResponse = await agent
        .get('/test')
        .expect(200);
      
      expect(testResponse.body.userId).toBe('user456');
      expect(testResponse.body.authenticated).toBe(true);
    });
  });

  describe('Session Statistics', () => {
    beforeEach(() => {
      mockRedisClient.keys.mockResolvedValue([
        'sess:session1',
        'sess:session2',
        'sess:session3'
      ]);
      
      mockRedisClient.ttl
        .mockResolvedValueOnce(3600) // 1 hour remaining
        .mockResolvedValueOnce(1800) // 30 minutes remaining
        .mockResolvedValueOnce(300);  // 5 minutes remaining
    });
    
    it('should get session statistics correctly', async () => {
      const stats = await getSessionStats();
      
      expect(stats).toHaveProperty('totalSessions', 3);
      expect(stats).toHaveProperty('activeSessions');
      expect(stats).toHaveProperty('averageTTL');
      expect(stats).toHaveProperty('sessionDistribution');
      expect(mockRedisClient.keys).toHaveBeenCalledWith('sess:*');
    });
    
    it('should handle Redis errors in statistics gracefully', async () => {
      mockRedisClient.keys.mockRejectedValue(new Error('Redis error'));
      
      const stats = await getSessionStats();
      
      expect(stats).toHaveProperty('error');
      expect(stats.totalSessions).toBe(0);
      expect(logger.error).toHaveBeenCalled();
    });
    
    it('should calculate session distribution correctly', async () => {
      const stats = await getSessionStats();
      
      expect(stats.sessionDistribution).toHaveProperty('expiringSoon'); // < 10 minutes
      expect(stats.sessionDistribution).toHaveProperty('active'); // 10-60 minutes
      expect(stats.sessionDistribution).toHaveProperty('longLived'); // > 60 minutes
    });
  });

  describe('Session Cleanup', () => {
    beforeEach(() => {
      mockRedisClient.keys.mockResolvedValue([
        'sess:expired1',
        'sess:expired2',
        'sess:active1'
      ]);
      
      mockRedisClient.ttl
        .mockResolvedValueOnce(-2) // Expired
        .mockResolvedValueOnce(-2) // Expired
        .mockResolvedValueOnce(1800); // Active
    });
    
    it('should clean up expired sessions', async () => {
      const result = await cleanupExpiredSessions();
      
      expect(result).toHaveProperty('cleaned', 2);
      expect(result).toHaveProperty('remaining', 1);
      expect(result).toHaveProperty('errors', 0);
      expect(mockRedisClient.del).toHaveBeenCalledWith('sess:expired1');
      expect(mockRedisClient.del).toHaveBeenCalledWith('sess:expired2');
      expect(mockRedisClient.del).not.toHaveBeenCalledWith('sess:active1');
    });
    
    it('should handle cleanup errors gracefully', async () => {
      mockRedisClient.del.mockRejectedValue(new Error('Delete error'));
      
      const result = await cleanupExpiredSessions();
      
      expect(result).toHaveProperty('errors', 2);
      expect(logger.error).toHaveBeenCalled();
    });
    
    it('should handle Redis connection errors during cleanup', async () => {
      mockRedisClient.keys.mockRejectedValue(new Error('Redis error'));
      
      const result = await cleanupExpiredSessions();
      
      expect(result).toHaveProperty('error');
      expect(result.cleaned).toBe(0);
    });
  });

  describe('Redis Store Events', () => {
    it('should handle Redis store connection events', () => {
      expect(mockRedisStore.on).toHaveBeenCalledWith('connect', expect.any(Function));
      expect(mockRedisStore.on).toHaveBeenCalledWith('error', expect.any(Function));
      expect(mockRedisStore.on).toHaveBeenCalledWith('disconnect', expect.any(Function));
    });
    
    it('should log Redis store errors', () => {
      const errorHandler = mockRedisStore.on.mock.calls.find(
        call => call[0] === 'error'
      )[1];
      
      const testError = new Error('Redis store error');
      errorHandler(testError);
      
      expect(logger.error).toHaveBeenCalledWith('Redis session store error:', testError);
    });
    
    it('should log Redis store connection events', () => {
      const connectHandler = mockRedisStore.on.mock.calls.find(
        call => call[0] === 'connect'
      )[1];
      
      const disconnectHandler = mockRedisStore.on.mock.calls.find(
        call => call[0] === 'disconnect'
      )[1];
      
      connectHandler();
      disconnectHandler();
      
      expect(logger.info).toHaveBeenCalledWith('Redis session store connected');
      expect(logger.warn).toHaveBeenCalledWith('Redis session store disconnected');
    });
  });

  describe('Session Security', () => {
    it('should set secure cookie in production', () => {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      
      // Re-import to get updated configuration
      jest.resetModules();
      
      const sessionConfig = session.mock.calls[0][0];
      expect(sessionConfig.cookie.secure).toBe(true);
      
      process.env.NODE_ENV = originalEnv;
    });
    
    it('should use httpOnly cookies', () => {
      const sessionConfig = session.mock.calls[0][0];
      expect(sessionConfig.cookie.httpOnly).toBe(true);
    });
    
    it('should use sameSite protection', () => {
      const sessionConfig = session.mock.calls[0][0];
      expect(sessionConfig.cookie.sameSite).toBe('lax');
    });
    
    it('should not save uninitialized sessions', () => {
      const sessionConfig = session.mock.calls[0][0];
      expect(sessionConfig.saveUninitialized).toBe(false);
    });
    
    it('should not resave unchanged sessions', () => {
      const sessionConfig = session.mock.calls[0][0];
      expect(sessionConfig.resave).toBe(false);
    });
  });

  describe('Session Persistence', () => {
    it('should persist session data to Redis', async () => {
      mockRedisStore.set.mockImplementation((sid, session, callback) => {
        callback(null);
      });
      
      const agent = request.agent(app);
      
      await agent
        .post('/login')
        .send({ userId: 'persistence-test' })
        .expect(200);
      
      expect(mockRedisStore.set).toHaveBeenCalled();
    });
    
    it('should retrieve session data from Redis', async () => {
      const sessionData = {
        userId: 'retrieved-user',
        loginTime: Date.now()
      };
      
      mockRedisStore.get.mockImplementation((sid, callback) => {
        callback(null, sessionData);
      });
      
      const agent = request.agent(app);
      
      const response = await agent
        .get('/test')
        .expect(200);
      
      expect(mockRedisStore.get).toHaveBeenCalled();
    });
    
    it('should handle session retrieval errors', async () => {
      mockRedisStore.get.mockImplementation((sid, callback) => {
        callback(new Error('Session retrieval error'));
      });
      
      const agent = request.agent(app);
      
      const response = await agent
        .get('/test')
        .expect(200);
      
      // Should still work with new session
      expect(response.body).toHaveProperty('sessionId');
    });
  });

  describe('Session Expiration', () => {
    it('should set correct TTL for sessions', () => {
      const redisStoreConfig = RedisStore.mock.calls[0][0];
      expect(redisStoreConfig.ttl).toBeGreaterThan(0);
    });
    
    it('should handle session expiration gracefully', async () => {
      mockRedisStore.get.mockImplementation((sid, callback) => {
        callback(null, null); // Session expired/not found
      });
      
      const agent = request.agent(app);
      
      const response = await agent
        .get('/test')
        .expect(200);
      
      expect(response.body.authenticated).toBe(false);
    });
  });
});

describe('Session Middleware Integration', () => {
  it('should integrate with RedisCache service', () => {
    expect(sessionCache.getClient).toHaveBeenCalled();
  });
  
  it('should use correct Redis client configuration', () => {
    const redisStoreConfig = RedisStore.mock.calls[0][0];
    expect(redisStoreConfig.client).toBe(mockRedisClient);
    expect(redisStoreConfig.prefix).toBe('sess:');
  });
  
  it('should disable touch to prevent Redis errors', () => {
    const redisStoreConfig = RedisStore.mock.calls[0][0];
    expect(redisStoreConfig.disableTouch).toBe(true);
  });
});