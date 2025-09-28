/**
 * Cache Initialization Service
 * 
 * Initializes cache services and starts automated cleanup
 * Implements requirement 4.3: Cache cleanup automation for expired entries
 */

import logger from "../config/logger.js";
import { SessionService } from "./sessionService.js";
import { cacheCleanupService } from "./cacheCleanupService.js";

export class CacheInitService {
  private static initialized = false;
  
  /**
   * Initialize cache services and start automation
   */
  static async initialize(): Promise<void> {
    if (this.initialized) {
      logger.warn("Cache services already initialized");
      return;
    }
    
    try {
      logger.info("Initializing cache services with security-optimized configuration");
      
      // Start cache cleanup automation (Requirement 4.3)
      SessionService.startCacheCleanupAutomation();
      
      // Log cache configuration
      const cacheStats = SessionService.getCacheStats();
      logger.info("Cache services initialized successfully", {
        sessionCacheKeys: cacheStats.session.keys,
        authCacheKeys: cacheStats.auth.keys,
        cleanupAutomation: true
      });
      
      // Perform initial cache health check
      const healthCheck = await SessionService.checkCacheHealth();
      if (healthCheck.needsCleanup) {
        logger.info("Initial cache cleanup recommended", {
          recommendations: healthCheck.recommendations
        });
        
        // Perform initial cleanup if needed
        await SessionService.forceCleanupExpiredEntries();
      }
      
      this.initialized = true;
      logger.info("Cache initialization completed successfully");
      
    } catch (error: any) {
      logger.error(`Cache initialization failed: ${error.message}`);
      throw error;
    }
  }
  
  /**
   * Shutdown cache services
   */
  static async shutdown(): Promise<void> {
    if (!this.initialized) {
      return;
    }
    
    try {
      logger.info("Shutting down cache services");
      
      // Stop cache cleanup automation
      SessionService.stopCacheCleanupAutomation();
      
      // Perform final cleanup
      await SessionService.forceCleanupExpiredEntries();
      
      this.initialized = false;
      logger.info("Cache services shutdown completed");
      
    } catch (error: any) {
      logger.error(`Cache shutdown failed: ${error.message}`);
    }
  }
  
  /**
   * Get cache initialization status
   */
  static isInitialized(): boolean {
    return this.initialized;
  }
  
  /**
   * Get cache health report
   */
  static async getHealthReport() {
    if (!this.initialized) {
      return {
        initialized: false,
        error: "Cache services not initialized"
      };
    }
    
    try {
      const cacheStats = SessionService.getCacheStats();
      const healthCheck = await SessionService.checkCacheHealth();
      const cleanupStats = SessionService.getCacheCleanupStats();
      
      return {
        initialized: true,
        cacheStats,
        healthCheck,
        cleanupStats,
        timestamp: new Date().toISOString()
      };
      
    } catch (error: any) {
      return {
        initialized: true,
        error: error.message,
        timestamp: new Date().toISOString()
      };
    }
  }
}

// Export for use in application startup
export const cacheInitService = CacheInitService;