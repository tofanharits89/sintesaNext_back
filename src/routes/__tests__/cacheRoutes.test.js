import { jest, describe, it, beforeEach, expect } from '@jest/globals';
import request from 'supertest';
import express from 'express';

// ESM mocks must be set up before importing module under test
await jest.unstable_mockModule('node-cache', () => ({ default: jest.fn() }));
await jest.unstable_mockModule('../../config/logger.js', () => ({
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() }
}));
// Allow service functions to be spied/mocked
const serviceModule = await import('../../services/cacheWarmingService.js');
const { getCacheWarmingStats, triggerCacheWarming } = serviceModule;
const NodeCache = (await import('node-cache')).default;
const cacheRoutes = (await import('../cacheRoutes.js')).default;

// Mock middleware
const mockAuthMiddleware = (req, res, next) => {
  req.user = { id: 'test-user-id', role: 'admin' };
  next();
};

const mockLoggingMiddleware = (req, res, next) => {
  next();
};

// Mock cache instances
const mockCacheInstance = {
  getStats: jest.fn(),
  keys: jest.fn(),
  del: jest.fn(),
  flushAll: jest.fn()
};

describe('Cache Routes', () => {
  let app;
  
  beforeEach(() => {
    jest.clearAllMocks();
    
    // Setup Express app with routes
    app = express();
    app.use(express.json());
    
    // Mock authentication middleware
    app.use((req, res, next) => mockAuthMiddleware(req, res, next));
    
    // Use cache routes
    app.use('/cache', cacheRoutes);
    
    // Mock NodeCache instances
    NodeCache.mockImplementation(() => mockCacheInstance);
    
    // Mock cache warming service
    getCacheWarmingStats.mockReturnValue({
      totalWarmed: 10,
      totalErrors: 1,
      lastWarmingTime: new Date().toISOString(),
      isWarming: false
    });
    
    triggerCacheWarming.mockResolvedValue({
      success: true,
      message: 'Cache warming completed',
      stats: {
        totalWarmed: 5,
        totalErrors: 0,
        lastWarmingTime: new Date().toISOString()
      }
    });
  });
  
  describe('GET /cache/stats', () => {
    it('should return comprehensive cache statistics', async () => {
      mockCacheInstance.getStats.mockReturnValue({
        hits: 100,
        misses: 20,
        keys: 50,
        ksize: 1024,
        vsize: 2048
      });
      
      mockCacheInstance.keys.mockReturnValue(['key1', 'key2', 'key3']);
      
      const response = await request(app)
        .get('/cache/stats')
        .expect(200);
      
      expect(response.body).toHaveProperty('success', true);
      expect(response.body.data).toHaveProperty('cacheStats');
      expect(response.body.data).toHaveProperty('warmingStats');
      
      // Check cache stats structure
      expect(response.body.data.cacheStats).toHaveProperty('dashboard');
      expect(response.body.data.cacheStats).toHaveProperty('financial');
      expect(response.body.data.cacheStats).toHaveProperty('user');
      expect(response.body.data.cacheStats).toHaveProperty('messaging');
      expect(response.body.data.cacheStats).toHaveProperty('default');
      
      // Check warming stats
      expect(response.body.data.warmingStats).toHaveProperty('totalWarmed', 10);
      expect(response.body.data.warmingStats).toHaveProperty('totalErrors', 1);
      expect(response.body.data.warmingStats).toHaveProperty('isWarming', false);
    });
    
    it('should handle cache stats errors gracefully', async () => {
      mockCacheInstance.getStats.mockImplementation(() => {
        throw new Error('Cache stats error');
      });
      
      const response = await request(app)
        .get('/cache/stats')
        .expect(500);
      
      expect(response.body).toHaveProperty('success', false);
      expect(response.body).toHaveProperty('message');
    });
  });
  
  describe('GET /cache/health', () => {
    it('should return cache health status', async () => {
      mockCacheInstance.getStats.mockReturnValue({
        hits: 80,
        misses: 20,
        keys: 100
      });
      
      const response = await request(app)
        .get('/cache/health')
        .expect(200);
      
      expect(response.body).toHaveProperty('success', true);
      expect(response.body.data).toHaveProperty('status', 'healthy');
      expect(response.body.data).toHaveProperty('hitRate');
      expect(response.body.data).toHaveProperty('totalKeys');
      expect(response.body.data).toHaveProperty('cacheTypes');
      
      // Hit rate should be calculated correctly (80/100 = 0.8)
      expect(response.body.data.hitRate).toBe(0.8);
    });
    
    it('should detect unhealthy cache with low hit rate', async () => {
      mockCacheInstance.getStats.mockReturnValue({
        hits: 10,
        misses: 90,
        keys: 50
      });
      
      const response = await request(app)
        .get('/cache/health')
        .expect(200);
      
      expect(response.body.data.status).toBe('degraded');
      expect(response.body.data.hitRate).toBe(0.1);
    });
    
    it('should handle zero requests gracefully', async () => {
      mockCacheInstance.getStats.mockReturnValue({
        hits: 0,
        misses: 0,
        keys: 0
      });
      
      const response = await request(app)
        .get('/cache/health')
        .expect(200);
      
      expect(response.body.data.status).toBe('healthy');
      expect(response.body.data.hitRate).toBe(0);
    });
  });
  
  describe('POST /cache/invalidate/pattern', () => {
    it('should invalidate cache by pattern', async () => {
      mockCacheInstance.keys.mockReturnValue([
        'GET:/api/v1/dashboard/stats',
        'GET:/api/v1/dashboard/charts',
        'GET:/api/v1/financial/rankings'
      ]);
      
      mockCacheInstance.del.mockReturnValue(2);
      
      const response = await request(app)
        .post('/cache/invalidate/pattern')
        .send({ pattern: 'dashboard' })
        .expect(200);
      
      expect(response.body).toHaveProperty('success', true);
      expect(response.body.data).toHaveProperty('invalidatedCount', 2);
      expect(response.body.data).toHaveProperty('pattern', 'dashboard');
      
      // Should have called del with matching keys
      expect(mockCacheInstance.del).toHaveBeenCalledWith([
        'GET:/api/v1/dashboard/stats',
        'GET:/api/v1/dashboard/charts'
      ]);
    });
    
    it('should require pattern parameter', async () => {
      const response = await request(app)
        .post('/cache/invalidate/pattern')
        .send({})
        .expect(400);
      
      expect(response.body).toHaveProperty('success', false);
      expect(response.body.message).toContain('Pattern is required');
    });
    
    it('should handle empty pattern matches', async () => {
      mockCacheInstance.keys.mockReturnValue([
        'GET:/api/v1/financial/rankings'
      ]);
      
      const response = await request(app)
        .post('/cache/invalidate/pattern')
        .send({ pattern: 'nonexistent' })
        .expect(200);
      
      expect(response.body.data.invalidatedCount).toBe(0);
    });
  });
  
  describe('POST /cache/invalidate/user', () => {
    it('should invalidate user-specific cache', async () => {
      mockCacheInstance.keys.mockReturnValue([
        'GET:/api/v1/auth/profile:user123',
        'GET:/api/v1/user/settings:user123',
        'GET:/api/v1/dashboard/stats:user456'
      ]);
      
      mockCacheInstance.del.mockReturnValue(2);
      
      const response = await request(app)
        .post('/cache/invalidate/user')
        .send({ userId: 'user123' })
        .expect(200);
      
      expect(response.body).toHaveProperty('success', true);
      expect(response.body.data).toHaveProperty('invalidatedCount', 2);
      expect(response.body.data).toHaveProperty('userId', 'user123');
    });
    
    it('should require userId parameter', async () => {
      const response = await request(app)
        .post('/cache/invalidate/user')
        .send({})
        .expect(400);
      
      expect(response.body).toHaveProperty('success', false);
      expect(response.body.message).toContain('User ID is required');
    });
  });
  
  describe('POST /cache/invalidate/dashboard', () => {
    it('should invalidate all dashboard cache', async () => {
      mockCacheInstance.keys.mockReturnValue([
        'GET:/api/v1/dashboard/stats',
        'GET:/api/v1/dashboard/charts',
        'GET:/api/v1/financial/rankings'
      ]);
      
      mockCacheInstance.del.mockReturnValue(2);
      
      const response = await request(app)
        .post('/cache/invalidate/dashboard')
        .expect(200);
      
      expect(response.body).toHaveProperty('success', true);
      expect(response.body.data).toHaveProperty('invalidatedCount', 2);
      expect(response.body.data).toHaveProperty('category', 'dashboard');
    });
  });
  
  describe('POST /cache/invalidate/financial', () => {
    it('should invalidate all financial cache', async () => {
      mockCacheInstance.keys.mockReturnValue([
        'GET:/api/v1/financial/rankings',
        'GET:/api/v1/financial/map-stats',
        'GET:/api/v1/dashboard/stats'
      ]);
      
      mockCacheInstance.del.mockReturnValue(2);
      
      const response = await request(app)
        .post('/cache/invalidate/financial')
        .expect(200);
      
      expect(response.body).toHaveProperty('success', true);
      expect(response.body.data).toHaveProperty('invalidatedCount', 2);
      expect(response.body.data).toHaveProperty('category', 'financial');
    });
  });
  
  describe('POST /cache/invalidate/messaging', () => {
    it('should invalidate all messaging cache', async () => {
      mockCacheInstance.keys.mockReturnValue([
        'GET:/api/v1/messaging/conversations',
        'GET:/api/v1/messaging/unread-count',
        'GET:/api/v1/dashboard/stats'
      ]);
      
      mockCacheInstance.del.mockReturnValue(2);
      
      const response = await request(app)
        .post('/cache/invalidate/messaging')
        .expect(200);
      
      expect(response.body).toHaveProperty('success', true);
      expect(response.body.data).toHaveProperty('invalidatedCount', 2);
      expect(response.body.data).toHaveProperty('category', 'messaging');
    });
  });
  
  describe('POST /cache/cleanup', () => {
    it('should perform cache cleanup', async () => {
      const response = await request(app)
        .post('/cache/cleanup')
        .expect(200);
      
      expect(response.body).toHaveProperty('success', true);
      expect(response.body.data).toHaveProperty('message', 'Cache cleanup completed');
      expect(response.body.data).toHaveProperty('timestamp');
    });
  });
  
  describe('POST /cache/reset-stats', () => {
    it('should reset cache statistics', async () => {
      const response = await request(app)
        .post('/cache/reset-stats')
        .expect(200);
      
      expect(response.body).toHaveProperty('success', true);
      expect(response.body.data).toHaveProperty('message', 'Cache statistics reset');
      expect(response.body.data).toHaveProperty('timestamp');
    });
  });
  
  describe('POST /cache/warm', () => {
    it('should trigger manual cache warming', async () => {
      const response = await request(app)
        .post('/cache/warm')
        .expect(200);
      
      expect(response.body).toHaveProperty('success', true);
      expect(response.body.data).toHaveProperty('message', 'Cache warming completed');
      expect(response.body.data).toHaveProperty('stats');
      
      expect(triggerCacheWarming).toHaveBeenCalled();
    });
    
    it('should handle cache warming errors', async () => {
      triggerCacheWarming.mockRejectedValue(new Error('Warming failed'));
      
      const response = await request(app)
        .post('/cache/warm')
        .expect(500);
      
      expect(response.body).toHaveProperty('success', false);
      expect(response.body.message).toContain('Failed to trigger cache warming');
    });
  });
  
  describe('GET /cache/warming-stats', () => {
    it('should return cache warming statistics', async () => {
      const response = await request(app)
        .get('/cache/warming-stats')
        .expect(200);
      
      expect(response.body).toHaveProperty('success', true);
      expect(response.body.data).toHaveProperty('totalWarmed', 10);
      expect(response.body.data).toHaveProperty('totalErrors', 1);
      expect(response.body.data).toHaveProperty('isWarming', false);
      
      expect(getCacheWarmingStats).toHaveBeenCalled();
    });
  });
  
  describe('Authentication', () => {
    it('should require authentication for all routes', async () => {
      // Create app without auth middleware
      const unauthApp = express();
      unauthApp.use(express.json());
      unauthApp.use('/cache', cacheRoutes);
      
      const response = await request(unauthApp)
        .get('/cache/stats')
        .expect(401);
      
      expect(response.body).toHaveProperty('success', false);
    });
  });
  
  describe('Error Handling', () => {
    it('should handle cache operation errors gracefully', async () => {
      mockCacheInstance.keys.mockImplementation(() => {
        throw new Error('Cache operation failed');
      });
      
      const response = await request(app)
        .post('/cache/invalidate/pattern')
        .send({ pattern: 'test' })
        .expect(500);
      
      expect(response.body).toHaveProperty('success', false);
      expect(response.body.message).toContain('Failed to invalidate cache by pattern');
    });
    
    it('should handle invalid JSON in request body', async () => {
      const response = await request(app)
        .post('/cache/invalidate/pattern')
        .set('Content-Type', 'application/json')
        .send('invalid json')
        .expect(400);
      
      expect(response.body).toHaveProperty('success', false);
    });
  });
  
  describe('Response Format', () => {
    it('should return consistent response format for success', async () => {
      const response = await request(app)
        .get('/cache/health')
        .expect(200);
      
      expect(response.body).toHaveProperty('success', true);
      expect(response.body).toHaveProperty('data');
      expect(response.body).toHaveProperty('timestamp');
    });
    
    it('should return consistent response format for errors', async () => {
      mockCacheInstance.getStats.mockImplementation(() => {
        throw new Error('Test error');
      });
      
      const response = await request(app)
        .get('/cache/stats')
        .expect(500);
      
      expect(response.body).toHaveProperty('success', false);
      expect(response.body).toHaveProperty('message');
      expect(response.body).toHaveProperty('timestamp');
    });
  });
  
  describe('Cache Key Patterns', () => {
    it('should correctly identify dashboard keys', async () => {
      mockCacheInstance.keys.mockReturnValue([
        'GET:/api/v1/dashboard/stats',
        'GET:/api/v1/dashboard/charts',
        'GET:/api/v1/dashboard/overview',
        'GET:/api/v1/financial/rankings'
      ]);
      
      mockCacheInstance.del.mockReturnValue(3);
      
      const response = await request(app)
        .post('/cache/invalidate/dashboard')
        .expect(200);
      
      expect(response.body.data.invalidatedCount).toBe(3);
      
      // Verify correct keys were selected
      const calledKeys = mockCacheInstance.del.mock.calls[0][0];
      expect(calledKeys).toContain('GET:/api/v1/dashboard/stats');
      expect(calledKeys).toContain('GET:/api/v1/dashboard/charts');
      expect(calledKeys).toContain('GET:/api/v1/dashboard/overview');
      expect(calledKeys).not.toContain('GET:/api/v1/financial/rankings');
    });
    
    it('should correctly identify financial keys', async () => {
      mockCacheInstance.keys.mockReturnValue([
        'GET:/api/v1/financial/rankings',
        'GET:/api/v1/financial/map-stats',
        'GET:/api/v1/financial/mbg/data',
        'GET:/api/v1/dashboard/stats'
      ]);
      
      mockCacheInstance.del.mockReturnValue(3);
      
      const response = await request(app)
        .post('/cache/invalidate/financial')
        .expect(200);
      
      expect(response.body.data.invalidatedCount).toBe(3);
      
      const calledKeys = mockCacheInstance.del.mock.calls[0][0];
      expect(calledKeys).toContain('GET:/api/v1/financial/rankings');
      expect(calledKeys).toContain('GET:/api/v1/financial/map-stats');
      expect(calledKeys).toContain('GET:/api/v1/financial/mbg/data');
      expect(calledKeys).not.toContain('GET:/api/v1/dashboard/stats');
    });
  });
});