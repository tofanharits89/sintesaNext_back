/**
 * Simplified Cache Management Module
 * Clean, focused cache operations without complex audit trails
 */

import { sessionCache, authCache } from './config.js';
import logger from '../../../../config/logger.js';

export class SimplifiedCacheManager {
  /**
   * Get cache statistics with health report structure (for backward compatibility)
   */
  static getCacheStats() {
    const sessionCacheSize = sessionCache.keys().length;
    const authCacheSize = authCache.keys().length;
    
    let status: 'healthy' | 'warning' = 'healthy';
    const issues: string[] = [];
    const metrics = {
      hitRate: 0, // Simplified version doesn't track this
      errorRate: 0, // Simplified version doesn't track this
    };
    
    if (sessionCacheSize > 8000) {
      status = 'warning';
      issues.push(`Session cache size: ${sessionCacheSize}/10000`);
    }
    
    if (authCacheSize > 4000) {
      status = 'warning';
      issues.push(`Auth cache size: ${authCacheSize}/5000`);
    }
    
    return {
      session: {
        keys: sessionCacheSize,
      },
      auth: {
        keys: authCacheSize,
      },
      status,
      issues,
      metrics,
      recommendations: [
        'Monitor cache sizes and consider TTL adjustments if needed',
        'Review cache invalidation patterns for optimization'
      ]
    };
  }

  /**
   * Generate cache health report (for backward compatibility)
   */
  static generateCacheHealthReport() {
    const sessionCacheSize = sessionCache.keys().length;
    const authCacheSize = authCache.keys().length;
    
    let status: 'healthy' | 'warning' = 'healthy';
    const issues: string[] = [];
    
    if (sessionCacheSize > 8000) {
      status = 'warning';
      issues.push(`Session cache size: ${sessionCacheSize}/10000`);
    }
    
    if (authCacheSize > 4000) {
      status = 'warning';
      issues.push(`Auth cache size: ${authCacheSize}/5000`);
    }
    
    return {
      status,
      metrics: {
        sessionCacheSize,
        authCacheSize,
      },
      issues,
      recommendations: [
        'Monitor cache sizes and consider TTL adjustments if needed',
        'Review cache invalidation patterns for optimization'
      ]
    };
  }

  /**
   * Generate cache keys without device fingerprinting
   */
  static generateCacheKeys(tokenHash?: string, refreshHash?: string, userId?: string): {
    sessionKey: string;
    authKey: string;
    userKey: string;
    refreshKey: string;
  } {
    return {
      sessionKey: tokenHash ? `session:token:${tokenHash}` : '',
      authKey: tokenHash ? `auth:${tokenHash}` : '',
      userKey: userId ? `user:${userId}` : '',
      refreshKey: refreshHash ? `session:refresh:${refreshHash}` : ''
    };
  }

  /**
   * Simple cache clearing
   */
  static clearCache(): void {
    sessionCache.flushAll();
    authCache.flushAll();
    logger.info("Session caches cleared");
  }

  /**
   * Get cache health status
   */
  static getHealthStatus() {
    const sessionCacheSize = sessionCache.keys().length;
    const authCacheSize = authCache.keys().length;
    
    let status: 'healthy' | 'warning' = 'healthy';
    const issues: string[] = [];
    
    if (sessionCacheSize > 8000) {
      status = 'warning';
      issues.push(`Session cache size: ${sessionCacheSize}/10000`);
    }
    
    if (authCacheSize > 4000) {
      status = 'warning';
      issues.push(`Auth cache size: ${authCacheSize}/5000`);
    }
    
    return {
      status,
      issues,
      metrics: {
        sessionCacheSize,
        authCacheSize,
      }
    };
  }
}