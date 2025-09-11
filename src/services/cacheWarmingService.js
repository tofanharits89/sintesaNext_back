import logger from '../config/logger.js';
import { sessionCache } from './redisCache.js';

/**
 * Backend Cache Warming Service
 * Preloads critical data into Redis cache on application startup
 */
class BackendCacheWarmer {
  constructor() {
    this.isWarming = false;
    this.warmingResults = {
      success: 0,
      failed: 0,
      skipped: 0,
      startTime: null,
      endTime: null
    };
  }

  /**
   * Initialize cache warming on application startup
   */
  async initializeCacheWarming() {
    if (this.isWarming) {
      logger.warn('🔥 Cache warming already in progress, skipping...');
      return;
    }

    try {
      this.isWarming = true;
      this.warmingResults.startTime = Date.now();
      
      logger.info('🔥 Starting backend cache warming...');
      
      // Warm critical endpoints in parallel
      await Promise.allSettled([
        this.warmHealthEndpoints(),
        this.warmAuthEndpoints(),
        this.warmDashboardData(),
        this.warmStaticData()
      ]);
      
      this.warmingResults.endTime = Date.now();
      const duration = this.warmingResults.endTime - this.warmingResults.startTime;
      
      logger.info(`🔥 Cache warming completed in ${duration}ms`, {
        success: this.warmingResults.success,
        failed: this.warmingResults.failed,
        skipped: this.warmingResults.skipped
      });
      
    } catch (error) {
      logger.error('❌ Cache warming failed:', error);
    } finally {
      this.isWarming = false;
    }
  }

  /**
   * Warm health check endpoints
   */
  async warmHealthEndpoints() {
    try {
      const healthData = {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        environment: process.env.NODE_ENV || 'development'
      };
      
      await this.setCacheData('health', '/health', healthData, 30); // 30 seconds TTL
      this.warmingResults.success++;
      
      logger.debug('✅ Health endpoints warmed');
    } catch (error) {
      logger.error('❌ Failed to warm health endpoints:', error);
      this.warmingResults.failed++;
    }
  }

  /**
   * Warm authentication-related data
   */
  async warmAuthEndpoints() {
    try {
      // Warm CSRF token endpoint (minimal data)
      const csrfData = {
        success: true,
        message: 'CSRF endpoint ready'
      };
      
      await this.setCacheData('auth', '/csrf-token', csrfData, 60); // 1 minute TTL
      this.warmingResults.success++;
      
      logger.debug('✅ Auth endpoints warmed');
    } catch (error) {
      logger.error('❌ Failed to warm auth endpoints:', error);
      this.warmingResults.failed++;
    }
  }

  /**
   * Warm dashboard data
   */
  async warmDashboardData() {
    try {
      // Warm basic dashboard stats (mock data for warming)
      const dashboardStats = {
        totalUsers: 0,
        activeUsers: 0,
        totalMessages: 0,
        systemHealth: 'good',
        lastUpdated: new Date().toISOString()
      };
      
      await this.setCacheData('dashboard', '/dashboard/stats', dashboardStats, 300); // 5 minutes TTL
      this.warmingResults.success++;
      
      logger.debug('✅ Dashboard data warmed');
    } catch (error) {
      logger.error('❌ Failed to warm dashboard data:', error);
      this.warmingResults.failed++;
    }
  }

  /**
   * Warm static data that rarely changes
   */
  async warmStaticData() {
    try {
      // Warm API info
      const apiInfo = {
        name: 'Sintesa Backend API',
        version: '1.0.0',
        status: 'running',
        timestamp: new Date().toISOString()
      };
      
      await this.setCacheData('static', '/', apiInfo, 3600); // 1 hour TTL
      this.warmingResults.success++;
      
      logger.debug('✅ Static data warmed');
    } catch (error) {
      logger.error('❌ Failed to warm static data:', error);
      this.warmingResults.failed++;
    }
  }

  /**
   * Set cache data with proper error handling
   */
  async setCacheData(cacheType, key, data, ttlSeconds) {
    try {
      // Generate cache key similar to middleware
      const cacheKey = `${cacheType}:${key}`;
      
      // Use Redis cache with TTL
      await sessionCache.set(cacheKey, data, ttlSeconds);
      
      logger.debug(`📦 Cached ${cacheKey} with TTL ${ttlSeconds}s`);
    } catch (error) {
      logger.error(`❌ Failed to set cache for ${cacheType}:${key}:`, error);
      throw error;
    }
  }

  /**
   * Get cache warming statistics
   */
  getWarmingStats() {
    return {
      ...this.warmingResults,
      isWarming: this.isWarming,
      duration: this.warmingResults.endTime && this.warmingResults.startTime 
        ? this.warmingResults.endTime - this.warmingResults.startTime 
        : null
    };
  }

  /**
   * Reset warming statistics
   */
  resetStats() {
    this.warmingResults = {
      success: 0,
      failed: 0,
      skipped: 0,
      startTime: null,
      endTime: null
    };
  }
}

// Create singleton instance
const backendCacheWarmer = new BackendCacheWarmer();

/**
 * Initialize cache warming (to be called on app startup)
 */
export const initializeBackendCacheWarming = async () => {
  // Add a small delay to ensure all services are ready
  setTimeout(async () => {
    await backendCacheWarmer.initializeCacheWarming();
  }, 1000); // 1 second delay
};

/**
 * Get cache warming statistics
 */
export const getCacheWarmingStats = () => {
  return backendCacheWarmer.getWarmingStats();
};

/**
 * Manual cache warming trigger
 */
export const triggerCacheWarming = async () => {
  return await backendCacheWarmer.initializeCacheWarming();
};

export default backendCacheWarmer;