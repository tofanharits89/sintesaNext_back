import { jest } from '@jest/globals';
// Hoisted ESM mocks
await jest.unstable_mockModule('node-cache', () => ({ default: jest.fn() }));
await jest.unstable_mockModule('../../config/logger.js', () => ({
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() }
}));
// Import after mocking
const { BackendCacheWarmer, initializeBackendCacheWarming, getCacheWarmingStats, triggerCacheWarming } = await import('../cacheWarmingService.js');
const NodeCache = (await import('node-cache')).default;

// Mocks handled by unstable_mockModule above

// Mock fetch
global.fetch = jest.fn();

describe('BackendCacheWarmer', () => {
  let cacheWarmer;
  let mockCache;
  let mockDashboardCache;
  let mockFinancialCache;
  let mockUserCache;
  
  beforeEach(() => {
    jest.clearAllMocks();
    
    // Create mock cache instances
    mockCache = {
      get: jest.fn(),
      set: jest.fn(),
      keys: jest.fn().mockReturnValue([]),
      getStats: jest.fn().mockReturnValue({ hits: 0, misses: 0, keys: 0 })
    };
    
    mockDashboardCache = { ...mockCache };
    mockFinancialCache = { ...mockCache };
    mockUserCache = { ...mockCache };
    
    // Mock NodeCache constructor
    NodeCache.mockImplementation((options) => {
      if (options && options.stdTTL === 30) return mockDashboardCache;
      if (options && options.stdTTL === 120) return mockFinancialCache;
      if (options && options.stdTTL === 300) return mockUserCache;
      return mockCache;
    });
    
    // Mock successful fetch responses
    fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ success: true, data: {} }),
      text: () => Promise.resolve('OK')
    });
    
    cacheWarmer = new BackendCacheWarmer();
  });
  
  describe('Constructor', () => {
    it('should initialize with empty warming set and stats', () => {
      expect(cacheWarmer.warmingInProgress.size).toBe(0);
      expect(cacheWarmer.stats.totalWarmed).toBe(0);
      expect(cacheWarmer.stats.totalErrors).toBe(0);
      expect(cacheWarmer.stats.lastWarmingTime).toBeNull();
    });
    
    it('should create cache instances with correct TTL', () => {
      expect(NodeCache).toHaveBeenCalledWith({ stdTTL: 30, checkperiod: 60 }); // dashboard
      expect(NodeCache).toHaveBeenCalledWith({ stdTTL: 120, checkperiod: 240 }); // financial
      expect(NodeCache).toHaveBeenCalledWith({ stdTTL: 300, checkperiod: 600 }); // user
      expect(NodeCache).toHaveBeenCalledWith({ stdTTL: 600, checkperiod: 1200 }); // default
    });
  });
  
  describe('Critical Endpoints Warming', () => {
    it('should warm health check endpoint', async () => {
      mockCache.get.mockReturnValue(null); // No cached data
      
      await cacheWarmer.warmCriticalEndpoints();
      
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/health'),
        expect.objectContaining({
          method: 'GET',
          headers: expect.objectContaining({
            'User-Agent': 'CacheWarmer/1.0'
          })
        })
      );
    });
    
    it('should warm auth verification endpoint', async () => {
      mockUserCache.get.mockReturnValue(null);
      
      await cacheWarmer.warmCriticalEndpoints();
      
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/auth/verify'),
        expect.objectContaining({
          method: 'GET'
        })
      );
    });
    
    it('should warm dashboard stats endpoint', async () => {
      mockDashboardCache.get.mockReturnValue(null);
      
      await cacheWarmer.warmCriticalEndpoints();
      
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/dashboard/stats'),
        expect.objectContaining({
          method: 'GET'
        })
      );
    });
    
    it('should skip warming if data is already cached', async () => {
      mockCache.get.mockReturnValue({ data: 'cached' });
      mockUserCache.get.mockReturnValue({ data: 'cached' });
      mockDashboardCache.get.mockReturnValue({ data: 'cached' });
      
      await cacheWarmer.warmCriticalEndpoints();
      
      expect(fetch).not.toHaveBeenCalled();
    });
    
    it('should update stats after successful warming', async () => {
      mockCache.get.mockReturnValue(null);
      mockUserCache.get.mockReturnValue(null);
      mockDashboardCache.get.mockReturnValue(null);
      
      await cacheWarmer.warmCriticalEndpoints();
      
      expect(cacheWarmer.stats.totalWarmed).toBeGreaterThan(0);
      expect(cacheWarmer.stats.lastWarmingTime).not.toBeNull();
    });
  });
  
  describe('High Priority Endpoints Warming', () => {
    it('should warm financial rankings endpoint', async () => {
      mockFinancialCache.get.mockReturnValue(null);
      
      await cacheWarmer.warmHighPriorityEndpoints();
      
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/financial/mbg/rankings'),
        expect.objectContaining({
          method: 'GET'
        })
      );
    });
    
    it('should warm financial map stats endpoint', async () => {
      mockFinancialCache.get.mockReturnValue(null);
      
      await cacheWarmer.warmHighPriorityEndpoints();
      
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/financial/mbg/map-stats'),
        expect.objectContaining({
          method: 'GET'
        })
      );
    });
    
    it('should warm dashboard charts endpoint', async () => {
      mockDashboardCache.get.mockReturnValue(null);
      
      await cacheWarmer.warmHighPriorityEndpoints();
      
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/dashboard/charts'),
        expect.objectContaining({
          method: 'GET'
        })
      );
    });
  });
  
  describe('Static Data Warming', () => {
    it('should warm static configuration endpoints', async () => {
      mockCache.get.mockReturnValue(null);
      
      await cacheWarmer.warmStaticData();
      
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/config/app'),
        expect.objectContaining({
          method: 'GET'
        })
      );
    });
    
    it('should cache static data with longer TTL', async () => {
      mockCache.get.mockReturnValue(null);
      
      await cacheWarmer.warmStaticData();
      
      expect(mockCache.set).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(Object),
        1800 // 30 minutes TTL for static data
      );
    });
  });
  
  describe('Duplicate Request Prevention', () => {
    it('should prevent duplicate warming requests', async () => {
      mockCache.get.mockReturnValue(null);
      
      // Start two warming operations simultaneously
      const promise1 = cacheWarmer.warmCriticalEndpoints();
      const promise2 = cacheWarmer.warmCriticalEndpoints();
      
      await Promise.all([promise1, promise2]);
      
      // Should only make one request per endpoint
      const healthCalls = fetch.mock.calls.filter(
        call => call[0].includes('/health')
      );
      expect(healthCalls).toHaveLength(1);
    });
    
    it('should allow warming after previous request completes', async () => {
      mockCache.get.mockReturnValue(null);
      
      // First warming
      await cacheWarmer.warmCriticalEndpoints();
      
      // Second warming (should be allowed)
      await cacheWarmer.warmCriticalEndpoints();
      
      // Should have been called twice
      const healthCalls = fetch.mock.calls.filter(
        call => call[0].includes('/health')
      );
      expect(healthCalls).toHaveLength(2);
    });
  });
  
  describe('Error Handling', () => {
    it('should handle network errors gracefully', async () => {
      mockCache.get.mockReturnValue(null);
      fetch.mockRejectedValue(new Error('Network error'));
      
      await expect(cacheWarmer.warmCriticalEndpoints()).resolves.toBeUndefined();
      expect(cacheWarmer.stats.totalErrors).toBeGreaterThan(0);
    });
    
    it('should handle HTTP errors gracefully', async () => {
      mockCache.get.mockReturnValue(null);
      fetch.mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error'
      });
      
      await cacheWarmer.warmCriticalEndpoints();
      expect(cacheWarmer.stats.totalErrors).toBeGreaterThan(0);
    });
    
    it('should continue warming other endpoints if one fails', async () => {
      mockCache.get.mockReturnValue(null);
      mockUserCache.get.mockReturnValue(null);
      mockDashboardCache.get.mockReturnValue(null);
      
      let callCount = 0;
      fetch.mockImplementation(() => {
        callCount++;
        if (callCount === 2) {
          return Promise.reject(new Error('Second call fails'));
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ success: true })
        });
      });
      
      await cacheWarmer.warmCriticalEndpoints();
      
      // Should have attempted all endpoints
      expect(fetch).toHaveBeenCalledTimes(3);
      expect(cacheWarmer.stats.totalWarmed).toBe(2); // 2 successful, 1 failed
      expect(cacheWarmer.stats.totalErrors).toBe(1);
    });
    
    it('should handle cache errors gracefully', async () => {
      mockCache.get.mockImplementation(() => {
        throw new Error('Cache error');
      });
      
      await expect(cacheWarmer.warmCriticalEndpoints()).resolves.toBeUndefined();
    });
  });
  
  describe('Cache Storage', () => {
    it('should store successful responses in appropriate cache', async () => {
      mockDashboardCache.get.mockReturnValue(null);
      
      const mockResponse = {
        ok: true,
        status: 200,
        headers: new Map([['content-type', 'application/json']]),
        json: () => Promise.resolve({ data: 'dashboard stats' })
      };
      
      fetch.mockResolvedValue(mockResponse);
      
      await cacheWarmer.warmCriticalEndpoints();
      
      expect(mockDashboardCache.set).toHaveBeenCalledWith(
        expect.stringContaining('/dashboard/stats'),
        expect.objectContaining({
          statusCode: 200,
          headers: expect.any(Object),
          body: expect.any(String)
        })
      );
    });
    
    it('should not cache error responses', async () => {
      mockCache.get.mockReturnValue(null);
      
      fetch.mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found'
      });
      
      await cacheWarmer.warmCriticalEndpoints();
      
      expect(mockCache.set).not.toHaveBeenCalled();
    });
  });
  
  describe('Performance Considerations', () => {
    it('should warm endpoints in parallel', async () => {
      mockCache.get.mockReturnValue(null);
      mockUserCache.get.mockReturnValue(null);
      mockDashboardCache.get.mockReturnValue(null);
      
      const startTime = Date.now();
      
      // Mock slow responses
      fetch.mockImplementation(() => 
        new Promise(resolve => 
          setTimeout(() => resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ success: true })
          }), 100)
        )
      );
      
      await cacheWarmer.warmCriticalEndpoints();
      
      const endTime = Date.now();
      const duration = endTime - startTime;
      
      // Should complete in roughly 100ms (parallel) rather than 300ms (sequential)
      expect(duration).toBeLessThan(200);
    });
  });
});

describe('Singleton Functions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ success: true })
    });
  });
  
  describe('initializeBackendCacheWarming', () => {
    it('should initialize cache warming with delay', async () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      // Mock setTimeout to execute immediately
      jest.spyOn(global, 'setTimeout').mockImplementation((fn) => {
        fn();
        return 123;
      });
      
      await initializeBackendCacheWarming();
      
      expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), 1000);
      
      consoleSpy.mockRestore();
    });
  });
  
  describe('getCacheWarmingStats', () => {
    it('should return current warming stats', () => {
      const stats = getCacheWarmingStats();
      
      expect(stats).toHaveProperty('totalWarmed');
      expect(stats).toHaveProperty('totalErrors');
      expect(stats).toHaveProperty('lastWarmingTime');
      expect(stats).toHaveProperty('isWarming');
    });
  });
  
  describe('triggerCacheWarming', () => {
    it('should trigger manual cache warming', async () => {
      const result = await triggerCacheWarming();
      
      expect(result).toHaveProperty('success', true);
      expect(result).toHaveProperty('message');
      expect(result).toHaveProperty('stats');
    });
    
    it('should handle warming errors in manual trigger', async () => {
      fetch.mockRejectedValue(new Error('Network error'));
      
      const result = await triggerCacheWarming();
      
      expect(result).toHaveProperty('success', true); // Should still succeed overall
      expect(result.stats.totalErrors).toBeGreaterThan(0);
    });
  });
});

describe('Cache Key Generation', () => {
  let cacheWarmer;
  
  beforeEach(() => {
    cacheWarmer = new BackendCacheWarmer();
  });
  
  it('should generate consistent cache keys', () => {
    const key1 = cacheWarmer.generateCacheKey('/api/v1/dashboard/stats');
    const key2 = cacheWarmer.generateCacheKey('/api/v1/dashboard/stats');
    
    expect(key1).toBe(key2);
    expect(key1).toBe('GET:/api/v1/dashboard/stats');
  });
  
  it('should include query parameters in cache key', () => {
    const key = cacheWarmer.generateCacheKey('/api/v1/financial/rankings?page=1&limit=10');
    
    expect(key).toBe('GET:/api/v1/financial/rankings?page=1&limit=10');
  });
});

describe('Cache Type Detection', () => {
  let cacheWarmer;
  
  beforeEach(() => {
    cacheWarmer = new BackendCacheWarmer();
  });
  
  it('should detect dashboard cache type', () => {
    const cache = cacheWarmer.getCacheForEndpoint('/api/v1/dashboard/stats');
    expect(cache).toBe(cacheWarmer.dashboardCache);
  });
  
  it('should detect financial cache type', () => {
    const cache = cacheWarmer.getCacheForEndpoint('/api/v1/financial/rankings');
    expect(cache).toBe(cacheWarmer.financialCache);
  });
  
  it('should detect user cache type', () => {
    const cache = cacheWarmer.getCacheForEndpoint('/api/v1/auth/profile');
    expect(cache).toBe(cacheWarmer.userCache);
  });
  
  it('should use default cache for unknown endpoints', () => {
    const cache = cacheWarmer.getCacheForEndpoint('/api/v1/unknown/endpoint');
    expect(cache).toBe(cacheWarmer.defaultCache);
  });
});