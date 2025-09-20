import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import request from 'supertest';
import express from 'express';

// Mock NodeCache and logger for ESM
await jest.unstable_mockModule('node-cache', () => ({ default: jest.fn() }));
await jest.unstable_mockModule('../../config/logger.ts', () => ({
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

const NodeCache = (await import('node-cache')).default;
const cacheModule = await import('../cacheMiddleware.ts');
const cacheMiddleware = cacheModule.default;
const { invalidateCache, cleanupExpiredCache, resetCaches } = cacheModule;

describe('Cache Middleware', () => {
  let app;
  let mockCache;
  let mockDashboardCache;
  let mockFinancialCache;
  let mockMessagingCache;
  let mockUserCache;

  beforeEach(() => {
    // Reset all mocks
    jest.clearAllMocks();
    
    // Reset cache instances to ensure fresh mocks are used
    resetCaches();
    
    // Create mock cache instances
    mockCache = {
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
      keys: jest.fn().mockReturnValue([]),
      flushAll: jest.fn(),
      getStats: jest.fn().mockReturnValue({ hits: 0, misses: 0, keys: 0 })
    };
    
    mockDashboardCache = { ...mockCache };
    mockFinancialCache = { ...mockCache };
    mockMessagingCache = { ...mockCache };
    mockUserCache = { ...mockCache };
    
    // Mock NodeCache constructor to return our mock instances
    NodeCache.mockImplementation((options) => {
      if (options && options.stdTTL === 30) return mockDashboardCache;
      if (options && options.stdTTL === 120) return mockFinancialCache;
      if (options && options.stdTTL === 1800) return mockMessagingCache;
      if (options && options.stdTTL === 300) return mockUserCache;
      return mockCache;
    });
    
    // Create Express app for testing
    app = express();
    app.use(express.json());
    app.use(cacheMiddleware);
    
    // Test routes
    app.get('/api/v1/dashboard/stats', (req, res) => {
      res.json({ data: 'dashboard stats', timestamp: Date.now() });
    });
    
    app.get('/api/v1/financial/rankings', (req, res) => {
      res.json({ data: 'financial rankings', timestamp: Date.now() });
    });
    
    app.get('/api/v1/messaging/conversations', (req, res) => {
      res.json({ data: 'conversations', timestamp: Date.now() });
    });
    
    app.get('/api/v1/auth/profile', (req, res) => {
      res.json({ data: 'user profile', timestamp: Date.now() });
    });
    
    app.get('/api/v1/other/endpoint', (req, res) => {
      res.json({ data: 'other data', timestamp: Date.now() });
    });
    
    app.post('/api/v1/dashboard/update', (req, res) => {
      res.json({ success: true });
    });
  });

  describe('Cache Type Detection', () => {
    it('should use dashboard cache for dashboard endpoints', async () => {
      mockDashboardCache.get.mockReturnValue(null);
      
      await request(app)
        .get('/api/v1/dashboard/stats')
        .expect(200);
      
      expect(mockDashboardCache.get).toHaveBeenCalled();
      expect(mockDashboardCache.set).toHaveBeenCalled();
    });
    
    it('should use financial cache for financial endpoints', async () => {
      mockFinancialCache.get.mockReturnValue(null);
      
      await request(app)
        .get('/api/v1/financial/rankings')
        .expect(200);
      
      expect(mockFinancialCache.get).toHaveBeenCalled();
      expect(mockFinancialCache.set).toHaveBeenCalled();
    });
    
    it('should use messaging cache for messaging endpoints', async () => {
      mockMessagingCache.get.mockReturnValue(null);
      
      await request(app)
        .get('/api/v1/messaging/conversations')
        .expect(200);
      
      expect(mockMessagingCache.get).toHaveBeenCalled();
      expect(mockMessagingCache.set).toHaveBeenCalled();
    });
    
    it('should use user cache for auth endpoints', async () => {
      mockUserCache.get.mockReturnValue(null);
      
      await request(app)
        .get('/api/v1/auth/profile')
        .expect(200);
      
      expect(mockUserCache.get).toHaveBeenCalled();
      expect(mockUserCache.set).toHaveBeenCalled();
    });
    
    it('should use default cache for other endpoints', async () => {
      mockCache.get.mockReturnValue(null);
      
      await request(app)
        .get('/api/v1/other/endpoint')
        .expect(200);
      
      expect(mockCache.get).toHaveBeenCalled();
      expect(mockCache.set).toHaveBeenCalled();
    });
  });

  describe('Cache Hit Behavior', () => {
    it('should return cached response when cache hit occurs', async () => {
      const cachedData = {
        statusCode: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ data: 'cached dashboard stats', cached: true })
      };
      
      mockDashboardCache.get.mockReturnValue(cachedData);
      
      const response = await request(app)
        .get('/api/v1/dashboard/stats')
        .expect(200);
      
      expect(response.body).toEqual({ data: 'cached dashboard stats', cached: true });
      expect(response.headers['x-cache']).toBe('HIT');
      expect(mockDashboardCache.set).not.toHaveBeenCalled();
    });
    
    it('should set correct cache headers on cache hit', async () => {
      const cachedData = {
        statusCode: 200,
        headers: { 
          'content-type': 'application/json',
          'custom-header': 'test-value'
        },
        body: JSON.stringify({ data: 'cached data' })
      };
      
      mockFinancialCache.get.mockReturnValue(cachedData);
      
      const response = await request(app)
        .get('/api/v1/financial/rankings')
        .expect(200);
      
      expect(response.headers['x-cache']).toBe('HIT');
      expect(response.headers['custom-header']).toBe('test-value');
    });
  });

  describe('Cache Miss Behavior', () => {
    it('should cache response on cache miss', async () => {
      mockDashboardCache.get.mockReturnValue(null);
      
      const response = await request(app)
        .get('/api/v1/dashboard/stats')
        .expect(200);
      
      expect(response.headers['x-cache']).toBe('MISS');
      expect(mockDashboardCache.set).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          statusCode: 200,
          headers: expect.any(Object),
          body: expect.any(String)
        })
      );
    });
    
    it('should generate correct cache key', async () => {
      mockFinancialCache.get.mockReturnValue(null);
      
      await request(app)
        .get('/api/v1/financial/rankings?page=1&limit=10')
        .expect(200);
      
      const expectedKey = 'GET:/api/v1/financial/rankings?page=1&limit=10';
      expect(mockFinancialCache.get).toHaveBeenCalledWith(expectedKey);
      expect(mockFinancialCache.set).toHaveBeenCalledWith(
        expectedKey,
        expect.any(Object)
      );
    });
  });

  describe('HTTP Method Filtering', () => {
    it('should not cache POST requests', async () => {
      await request(app)
        .post('/api/v1/dashboard/update')
        .send({ data: 'test' })
        .expect(200);
      
      expect(mockDashboardCache.get).not.toHaveBeenCalled();
      expect(mockDashboardCache.set).not.toHaveBeenCalled();
    });
    
    it('should only cache GET requests', async () => {
      mockCache.get.mockReturnValue(null);
      
      await request(app)
        .get('/api/v1/other/endpoint')
        .expect(200);
      
      expect(mockCache.get).toHaveBeenCalled();
      expect(mockCache.set).toHaveBeenCalled();
    });
  });

  describe('Vary Headers', () => {
    it('should set Vary header for user-specific endpoints', async () => {
      mockUserCache.get.mockReturnValue(null);
      
      const response = await request(app)
        .get('/api/v1/auth/profile')
        .set('Authorization', 'Bearer token123')
        .expect(200);
      
      expect(response.headers['vary']).toContain('Authorization');
    });
    
    it('should set Vary header for Accept-Language', async () => {
      mockCache.get.mockReturnValue(null);
      
      const response = await request(app)
        .get('/api/v1/other/endpoint')
        .set('Accept-Language', 'id-ID')
        .expect(200);
      
      expect(response.headers['vary']).toContain('Accept-Language');
    });
  });

  describe('Error Handling', () => {
    it('should handle cache get errors gracefully', async () => {
      mockDashboardCache.get.mockImplementation(() => {
        throw new Error('Cache get error');
      });
      
      const response = await request(app)
        .get('/api/v1/dashboard/stats')
        .expect(200);
      
      expect(response.headers['x-cache']).toBe('MISS');
      expect(response.body.data).toBe('dashboard stats');
    });
    
    it('should handle cache set errors gracefully', async () => {
      mockFinancialCache.get.mockReturnValue(null);
      mockFinancialCache.set.mockImplementation(() => {
        throw new Error('Cache set error');
      });
      
      const response = await request(app)
        .get('/api/v1/financial/rankings')
        .expect(200);
      
      expect(response.body.data).toBe('financial rankings');
    });
  });

  describe('Cache Key Generation', () => {
    it('should include query parameters in cache key', async () => {
      mockCache.get.mockReturnValue(null);
      
      await request(app)
        .get('/api/v1/other/endpoint?param1=value1&param2=value2')
        .expect(200);
      
      expect(mockCache.get).toHaveBeenCalledWith(
        'GET:/api/v1/other/endpoint?param1=value1&param2=value2'
      );
    });
    
    it('should include user ID in cache key for user-specific endpoints', async () => {
      mockUserCache.get.mockReturnValue(null);
      
      // Create a new app with user middleware before cache middleware
      const testApp = express();
      testApp.use(express.json());
      
      // Add user middleware first
      testApp.use((req, res, next) => {
        req.user = { id: 'user123' };
        next();
      });
      
      // Then add cache middleware
      testApp.use(cacheMiddleware);
      
      // Add the test route
      testApp.get('/api/v1/auth/profile', (req, res) => {
        res.json({ data: 'user profile', timestamp: Date.now() });
      });
      
      await request(testApp)
        .get('/api/v1/auth/profile')
        .expect(200);
      
      expect(mockUserCache.get).toHaveBeenCalledWith(
        expect.stringContaining('user123')
      );
    });
  });
});

describe('Cache Invalidation', () => {
  let mockCaches;
  
  beforeEach(() => {
    mockCaches = {
      dashboard: {
        keys: jest.fn().mockReturnValue(['key1', 'key2']),
        del: jest.fn()
      },
      financial: {
        keys: jest.fn().mockReturnValue(['key3', 'key4']),
        del: jest.fn()
      },
      messaging: {
        keys: jest.fn().mockReturnValue(['key5']),
        del: jest.fn()
      },
      user: {
        keys: jest.fn().mockReturnValue(['key6']),
        del: jest.fn()
      },
      default: {
        keys: jest.fn().mockReturnValue(['key7']),
        del: jest.fn()
      }
    };
  });
  
  it('should invalidate cache by pattern', () => {
    mockCaches.dashboard.keys.mockReturnValue([
      'GET:/api/v1/dashboard/stats',
      'GET:/api/v1/dashboard/charts',
      'GET:/api/v1/other/endpoint'
    ]);
    
    invalidateCache('dashboard', mockCaches);
    
    expect(mockCaches.dashboard.del).toHaveBeenCalledWith('GET:/api/v1/dashboard/stats');
    expect(mockCaches.dashboard.del).toHaveBeenCalledWith('GET:/api/v1/dashboard/charts');
    expect(mockCaches.dashboard.del).toHaveBeenCalledWith('GET:/api/v1/other/endpoint');
  });
  
  it('should invalidate user-specific cache', () => {
    mockCaches.user.keys.mockReturnValue([
      'GET:/api/v1/auth/profile:user123',
      'GET:/api/v1/auth/profile:user456',
      'GET:/api/v1/auth/settings:user123'
    ]);
    
    invalidateCache('user', mockCaches, 'user123');
    
    expect(mockCaches.user.del).toHaveBeenCalledWith('GET:/api/v1/auth/profile:user123');
    expect(mockCaches.user.del).toHaveBeenCalledWith('GET:/api/v1/auth/settings:user123');
    expect(mockCaches.user.del).not.toHaveBeenCalledWith('GET:/api/v1/auth/profile:user456');
  });
  
  it('should handle invalidation errors gracefully', () => {
    mockCaches.dashboard.keys.mockImplementation(() => {
      throw new Error('Keys error');
    });
    
    expect(() => invalidateCache('dashboard', mockCaches)).not.toThrow();
  });
});

describe('Cache Cleanup', () => {
  let mockCaches;
  
  beforeEach(() => {
    mockCaches = {
      dashboard: { flushAll: jest.fn() },
      financial: { flushAll: jest.fn() },
      messaging: { flushAll: jest.fn() },
      user: { flushAll: jest.fn() },
      default: { flushAll: jest.fn() }
    };
  });
  
  it('should clean up expired cache entries', () => {
    cleanupExpiredCache(mockCaches);
    
    expect(mockCaches.dashboard.flushAll).toHaveBeenCalled();
    expect(mockCaches.financial.flushAll).toHaveBeenCalled();
    expect(mockCaches.messaging.flushAll).toHaveBeenCalled();
    expect(mockCaches.user.flushAll).toHaveBeenCalled();
    expect(mockCaches.default.flushAll).toHaveBeenCalled();
  });
  
  it('should handle cleanup errors gracefully', () => {
    mockCaches.dashboard.flushAll.mockImplementation(() => {
      throw new Error('Cleanup error');
    });
    
    expect(() => cleanupExpiredCache(mockCaches)).not.toThrow();
  });
});