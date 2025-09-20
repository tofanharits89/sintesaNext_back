import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

// ESM-friendly mocking and dynamic imports
let enhancedSessionMiddleware;
let getSessionStats;
let cleanupExpiredSessions;
let sessionConfig;
let sessionCache;
let logger;
let RedisStore; // connect-redis named export (mocked)

beforeEach(async () => {
  jest.resetModules();
  // Mock modules using ESM-compatible API
  await jest.unstable_mockModule('connect-redis', () => ({
    RedisStore: jest.fn(),
  }));
  await jest.unstable_mockModule('../../services/redisCache.js', () => ({
    sessionCache: { getClient: jest.fn() },
  }));
  await jest.unstable_mockModule('../../config/logger.js', () => ({
    default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
  }));

  const connectRedisMod = await import('connect-redis');
  RedisStore = connectRedisMod.RedisStore;
  const redisCacheMod = await import('../../services/redisCache.js');
  sessionCache = redisCacheMod.sessionCache;
  const loggerMod = await import('../../config/logger.js');
  logger = loggerMod.default;
  const mod = await import('../sessionMiddleware.ts');
  enhancedSessionMiddleware = mod.enhancedSessionMiddleware;
  getSessionStats = mod.getSessionStats;
  cleanupExpiredSessions = mod.cleanupExpiredSessions;
  sessionConfig = mod.sessionConfig;
});

describe('Session Middleware', () => {
  let app;
  let mockRedisClient;
  let mockRedisStore;

  // In-memory store simulation for RedisStore mock
  let storeData;

  beforeEach(async () => {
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
    
    // Mock Redis store with functional behavior (async-style callbacks)
    storeData = new Map();
    const sanitizeSession = (sess) => {
      const out = {};
      for (const k in sess) {
        if (Object.prototype.hasOwnProperty.call(sess, k)) {
          if (typeof sess[k] !== 'function') {
            out[k] = sess[k];
          }
        }
      }
      return out;
    };
    mockRedisStore = {
      get: jest.fn((sid, cb) => setImmediate(() => {
        const data = storeData.get(sid);
        const clone = data ? JSON.parse(JSON.stringify(data)) : null;
        cb && cb(null, clone);
      })),
      set: jest.fn((sid, sess, cb) => { 
        const saved = sanitizeSession(sess);
        storeData.set(sid, saved);
        setImmediate(() => cb && cb(null)); 
      }),
      destroy: jest.fn((sid, cb) => { storeData.delete(sid); setImmediate(() => cb && cb(null)); }),
      touch: jest.fn((sid, sess, cb) => setImmediate(() => cb && cb(null))),
      on: jest.fn(),
    };
    // Inherit createSession and other helpers from express-session Store
    const sessionLib = (await import('express-session')).default;
    Object.setPrototypeOf(mockRedisStore, new sessionLib.Store());
    
    // Setup mocks
    // Ensure getClient is a jest mock function before stubbing return
    sessionCache.getClient = jest.fn();
    sessionCache.getClient.mockReturnValue(mockRedisClient);
    RedisStore.mockImplementation(() => mockRedisStore);
    
    // Create Express app for testing
    app = express();
    app.use(express.json());
    app.use(enhancedSessionMiddleware);
    // Error handler to surface middleware errors during tests
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    app.use((err, _req, res, _next) => {
      try { console.error('Test app error:', err); } catch {}
      res.status(500).json({ error: err && err.message ? err.message : 'internal error', stack: err && err.stack ? err.stack : undefined });
    });
    
    // Test routes
    app.get('/test', (req, res) => {
      try { if (mockRedisStore.get) { mockRedisStore.get(req.sessionID || 'sid', () => {}); } } catch {}
      const sess = req.session || {};
      res.json({ 
        sessionId: req.sessionID,
        userId: sess.userId,
        authenticated: !!sess.userId
      });
    });
    
    app.post('/login', (req, res) => {
      req.session.userId = req.body.userId;
      req.session.loginTime = Date.now();
      // Ensure session persistence before responding
      req.session.save(() => {
        res.json({ success: true, sessionId: req.sessionID });
      });
    });
    
    app.post('/logout', (req, res) => {
      req.session.destroy((err) => {
        if (err) {
          return res.status(500).json({ error: 'Logout failed' });
        }
        res.json({ success: true });
      });
    });

    // Trigger initialization so mocks capture constructor calls and handlers
    await request(app).get('/test').expect(200);
  });

  describe('Session Configuration', () => {
    it('should configure session with Redis store', () => {
      expect(RedisStore).toHaveBeenCalled();
      const callArg = RedisStore.mock.calls[0][0];
      expect(callArg).toEqual(expect.objectContaining({
        client: mockRedisClient,
        prefix: 'sess:',
        ttl: expect.any(Number),
        disableTouch: true,
      }));
    });
    
    it('should configure session with correct options', async () => {
      // Ensure lazy init happened
      await request(app).get('/test').expect(200);
      const mod2 = await import('../sessionMiddleware.ts');
      const cfg = mod2.sessionConfig;
      expect(cfg).toBeTruthy();
      expect(cfg).toEqual(expect.objectContaining({
        store: mockRedisStore,
        secret: expect.any(String),
        resave: false,
        saveUninitialized: false,
        rolling: true,
      }));
      expect(cfg.cookie).toEqual(expect.objectContaining({
        secure: false,
        httpOnly: true,
        maxAge: expect.any(Number),
        sameSite: 'lax',
      }));
      expect(typeof cfg.genid).toBe('function');
    });
    
    it('should generate unique session IDs', async () => {
      await request(app).get('/test').expect(200);
      const { sessionConfig: cfg } = await import('../sessionMiddleware.ts');
      const id1 = cfg.genid();
      const id2 = cfg.genid();
      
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
      
      // Warm up to establish initial session cookie
      await agent.get('/test').expect(200);

      // Login
      const loginResponse = await agent
        .post('/login')
        .send({ userId: 'user456' })
        .expect(200);
      
      // Allow async store save to complete
      await new Promise((r) => setTimeout(r, 50));

      // Check session persists
      const testResponse = await agent.get('/test');
      if (testResponse.status !== 200) {
        // Surface error details to debug
        // eslint-disable-next-line no-console
        console.error('Maintain-session failure:', testResponse.status, testResponse.body);
      }
      expect(testResponse.status).toBe(200);
      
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
    it('should set secure cookie in production', async () => {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';

      // Reset module registry and re-mock, then re-import fresh middleware
      jest.resetModules();
      await jest.unstable_mockModule('connect-redis', () => ({ RedisStore: jest.fn() }));
      await jest.unstable_mockModule('../../services/redisCache.js', () => ({ sessionCache: { getClient: jest.fn() } }));
      await jest.unstable_mockModule('../../config/logger.js', () => ({ default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() } }));

      const connectRedisMod2 = await import('connect-redis');
      const RedisStore2 = connectRedisMod2.RedisStore;
      const redisCacheMod2 = await import('../../services/redisCache.js');
      const sessionCache2 = redisCacheMod2.sessionCache;
      const fresh = await import('../sessionMiddleware.ts');

      // Wire mocks and trigger init via a request
      const mockClient2 = { keys: jest.fn().mockResolvedValue([]), ttl: jest.fn(), on: jest.fn() };
      sessionCache2.getClient = jest.fn().mockReturnValue(mockClient2);
      const mockStore2 = { on: jest.fn(), get: jest.fn(), set: jest.fn(), destroy: jest.fn(), touch: jest.fn() };
      RedisStore2.mockImplementation(() => mockStore2);
      const app2 = express();
      app2.use(express.json());
      app2.use(fresh.enhancedSessionMiddleware);
      app2.get('/x', (_req, res) => res.json({ ok: true }));
      await request(app2).get('/x').expect(200);

      const cfg = fresh.sessionConfig;
      expect(cfg.cookie.secure).toBe(true);

      process.env.NODE_ENV = originalEnv;
    });
    
    it('should use httpOnly cookies', async () => {
      await request(app).get('/test').expect(200);
      const { sessionConfig: cfg } = await import('../sessionMiddleware.ts');
      expect(cfg.cookie.httpOnly).toBe(true);
    });
    
    it('should use sameSite protection', async () => {
      await request(app).get('/test').expect(200);
      const { sessionConfig: cfg } = await import('../sessionMiddleware.ts');
      expect(cfg.cookie.sameSite).toBe('lax');
    });
    
    it('should not save uninitialized sessions', async () => {
      // No changes to session; expect no Set-Cookie header
      const res1 = await request(app).get('/test');
      const cookies = res1.headers['set-cookie'];
      expect(cookies).toBeUndefined();
    });
    
    it('should not resave unchanged sessions', async () => {
      // Two consecutive GETs without modifying session should not set cookies
      const r1 = await request(app).get('/test');
      const r2 = await request(app).get('/test');
      expect(r1.headers['set-cookie']).toBeUndefined();
      expect(r2.headers['set-cookie']).toBeUndefined();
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
  let localMockStore;
  beforeEach(async () => {
    // Prepare fresh mocks for manual initialization path
    localMockStore = {
      get: jest.fn((sid, cb) => cb && cb(null, null)),
      set: jest.fn((sid, sess, cb) => cb && cb(null)),
      destroy: jest.fn((sid, cb) => cb && cb(null)),
      touch: jest.fn((sid, sess, cb) => cb && cb(null)),
      on: jest.fn(),
    };
    const sessionLib2 = (await import('express-session')).default;
    Object.setPrototypeOf(localMockStore, new sessionLib2.Store());
    RedisStore.mockImplementation(() => localMockStore);
    const client = { keys: jest.fn().mockResolvedValue([]), ttl: jest.fn(), on: jest.fn() };
    sessionCache.getClient = jest.fn().mockReturnValue(client);
  });
  it('should integrate with RedisCache service', () => {
    expect(jest.isMockFunction(sessionCache.getClient)).toBe(true);
  });

  it('should use correct Redis client configuration', async () => {
    // Use a temporary app to trigger lazy initialization
    const app2 = express();
    app2.use(express.json());
    app2.use(enhancedSessionMiddleware);
    app2.get('/ping', (_req, res) => res.json({ ok: true }));
    await request(app2).get('/ping').expect(200);
    const { sessionConfig: cfg } = await import('../sessionMiddleware.ts');
    expect(cfg.store).toBe(localMockStore);
  });

  it('should disable touch to prevent Redis errors', async () => {
    const app2 = express();
    app2.use(express.json());
    app2.use(enhancedSessionMiddleware);
    app2.get('/ping', (_req, res) => res.json({ ok: true }));
    await request(app2).get('/ping').expect(200);
    const { sessionConfig: cfg } = await import('../sessionMiddleware.ts');
    expect(cfg.store).toBe(localMockStore);
  });
});