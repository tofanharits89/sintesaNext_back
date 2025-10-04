/**
 * Cache Management Module
 */

import { sessionCache, authCache, MAX_AUDIT_ENTRIES } from './config.js';
import { 
  SessionCacheStats, 
  CacheAuditEntry, 
  CachePerformanceMetrics,
  CacheKeyFormat 
} from './types.js';
import logger from '../../../../config/logger.js';

// Cache statistics with enhanced tracking
let cacheStats: SessionCacheStats = {
  hits: 0,
  misses: 0,
  sets: 0,
  deletes: 0,
};

// In-memory audit trail (limited size for performance)
const cacheAuditTrail: CacheAuditEntry[] = [];

// Cache performance metrics
let performanceMetrics: CachePerformanceMetrics = {
  totalOperations: 0,
  averageResponseTime: 0,
  hitRate: 0,
  errorRate: 0,
  lastResetTime: new Date().toISOString()
};

export class CacheManager {
  static getCacheStats() {
    return {
      session: {
        keys: sessionCache.keys().length,
        stats: sessionCache.getStats(),
      },
      auth: {
        keys: authCache.keys().length,
        stats: authCache.getStats(),
      },
      stats: cacheStats,
      performance: performanceMetrics,
    };
  }

  static addAuditEntry(entry: Omit<CacheAuditEntry, 'timestamp'>): void {
    // Sample audit entries (1 in 100) to reduce overhead
    if (Math.random() > 0.01) return;
    
    const auditEntry: CacheAuditEntry = {
      ...entry,
      timestamp: new Date().toISOString()
    };
    
    cacheAuditTrail.push(auditEntry);
    
    if (cacheAuditTrail.length > MAX_AUDIT_ENTRIES) {
      cacheAuditTrail.shift();
    }
    
    // Reduced logging frequency
    if (process.env.LOG_LEVEL === 'debug' && Math.random() < 0.1) {
      logger.debug(`Cache operation: ${entry.operation}`, {
        cacheType: entry.cacheType,
        success: entry.success,
        duration: entry.duration
      });
    }
  }

  static trackPerformance(operation: string, startTime: number, success: boolean): void {
    const duration = Date.now() - startTime;
    performanceMetrics.totalOperations++;
    
    // Update average response time (rolling average)
    performanceMetrics.averageResponseTime = 
      (performanceMetrics.averageResponseTime * (performanceMetrics.totalOperations - 1) + duration) / 
      performanceMetrics.totalOperations;
    
    // Update hit rate
    if (operation === 'get') {
      const totalGets = cacheStats.hits + cacheStats.misses;
      performanceMetrics.hitRate = totalGets > 0 ? (cacheStats.hits / totalGets) * 100 : 0;
    }
    
    // Update error rate
    if (!success) {
      performanceMetrics.errorRate = 
        (performanceMetrics.errorRate * (performanceMetrics.totalOperations - 1) + 1) / 
        performanceMetrics.totalOperations;
    }
  }

  static generateCacheKeys(tokenHash?: string, refreshHash?: string, userId?: string, deviceFingerprint?: string): CacheKeyFormat {
    // Include device fingerprint in cache keys to prevent cross-device cache sharing
    const deviceSuffix = deviceFingerprint ? `:${deviceFingerprint.slice(0, 8)}` : '';
    
    return {
      sessionKey: tokenHash ? `session:token:${tokenHash}${deviceSuffix}` : '',
      authKey: tokenHash ? `auth:${tokenHash}${deviceSuffix}` : '',
      userKey: userId ? `user:${userId}${deviceSuffix}` : '',
      refreshKey: refreshHash ? `session:refresh:${refreshHash}${deviceSuffix}` : ''
    };
  }

  static getCacheAuditTrail(limit: number = 100): CacheAuditEntry[] {
    return cacheAuditTrail.slice(-limit);
  }

  static getCacheAuditTrailFiltered(filters: {
    operation?: string;
    cacheType?: string;
    userId?: string;
    sessionId?: string;
    success?: boolean;
    since?: string;
  }, limit: number = 100): CacheAuditEntry[] {
    let filtered = cacheAuditTrail;

    if (filters.operation) {
      filtered = filtered.filter(entry => entry.operation === filters.operation);
    }
    if (filters.cacheType) {
      filtered = filtered.filter(entry => entry.cacheType === filters.cacheType);
    }
    if (filters.userId) {
      filtered = filtered.filter(entry => entry.userId === filters.userId);
    }
    if (filters.sessionId) {
      filtered = filtered.filter(entry => entry.sessionId === filters.sessionId);
    }
    if (filters.success !== undefined) {
      filtered = filtered.filter(entry => entry.success === filters.success);
    }
    if (filters.since) {
      const sinceDate = new Date(filters.since);
      filtered = filtered.filter(entry => new Date(entry.timestamp) >= sinceDate);
    }

    return filtered.slice(-limit);
  }

  static resetMetrics(): void {
    performanceMetrics = {
      totalOperations: 0,
      averageResponseTime: 0,
      hitRate: 0,
      errorRate: 0,
      lastResetTime: new Date().toISOString()
    };
    
    cacheStats = {
      hits: 0,
      misses: 0,
      sets: 0,
      deletes: 0,
    };

    logger.info('Cache performance metrics reset');
  }

  static generateHealthReport(): {
    status: 'healthy' | 'warning' | 'critical';
    metrics: CachePerformanceMetrics;
    issues: string[];
    recommendations: string[];
  } {
    const issues: string[] = [];
    const recommendations: string[] = [];
    
    // Check hit rate
    if (performanceMetrics.hitRate < 50) {
      issues.push(`Low cache hit rate: ${performanceMetrics.hitRate.toFixed(2)}%`);
      recommendations.push('Consider increasing cache TTL or reviewing cache invalidation strategy');
    }
    
    // Check error rate
    if (performanceMetrics.errorRate > 5) {
      issues.push(`High cache error rate: ${performanceMetrics.errorRate.toFixed(2)}%`);
      recommendations.push('Investigate cache operation errors and improve error handling');
    }
    
    // Check response time
    if (performanceMetrics.averageResponseTime > 100) {
      issues.push(`High average response time: ${performanceMetrics.averageResponseTime.toFixed(2)}ms`);
      recommendations.push('Consider cache optimization or infrastructure improvements');
    }
    
    // Check cache size
    const sessionCacheSize = sessionCache.keys().length;
    const authCacheSize = authCache.keys().length;
    
    if (sessionCacheSize > 8000) {
      issues.push(`Session cache size approaching limit: ${sessionCacheSize}/10000`);
      recommendations.push('Consider reducing session cache TTL or implementing cache cleanup');
    }
    
    if (authCacheSize > 4000) {
      issues.push(`Auth cache size approaching limit: ${authCacheSize}/5000`);
      recommendations.push('Consider reducing auth cache TTL or implementing cache cleanup');
    }
    
    // Determine overall status
    let status: 'healthy' | 'warning' | 'critical' = 'healthy';
    if (issues.length > 0) {
      status = issues.some(issue => 
        issue.includes('critical') || 
        performanceMetrics.errorRate > 10 || 
        performanceMetrics.averageResponseTime > 200
      ) ? 'critical' : 'warning';
    }
    
    return {
      status,
      metrics: performanceMetrics,
      issues,
      recommendations
    };
  }

  static clearCache(): void {
    sessionCache.flushAll();
    authCache.flushAll();
    cacheStats = { hits: 0, misses: 0, sets: 0, deletes: 0 };
    logger.info("Session caches cleared");
  }

  static updateStats(type: 'hits' | 'misses' | 'sets' | 'deletes', count: number = 1): void {
    cacheStats[type] += count;
  }
}