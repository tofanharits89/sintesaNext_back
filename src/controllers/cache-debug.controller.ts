/**
 * Cache Debugging Controller
 * Provides endpoints for cache inspection, health checks, and performance monitoring
 */

import { Request, Response } from "express";
import { SessionService } from "../services/sessionService.js";
import { cacheMonitor } from "../utils/cache-monitor.js";
import logger from "../config/logger.js";

export class CacheDebugController {
  /**
   * Get comprehensive cache statistics
   * GET /api/debug/cache/stats
   */
  static async getCacheStats(req: Request, res: Response): Promise<void> {
    try {
      const stats = SessionService.getCacheStats();
      
      // Add additional runtime information
      const runtimeStats = {
        ...stats,
        runtime: {
          nodeVersion: process.version,
          uptime: process.uptime(),
          memoryUsage: process.memoryUsage(),
          timestamp: new Date().toISOString()
        }
      };

      logger.debug('Cache stats requested', { 
        requestId: req.headers['x-request-id'],
        userAgent: req.headers['user-agent']
      });

      res.json({
        success: true,
        data: runtimeStats
      });
    } catch (error: any) {
      logger.error(`Error getting cache stats: ${error.message}`);
      res.status(500).json({
        success: false,
        error: 'Failed to retrieve cache statistics'
      });
    }
  }

  /**
   * Get cache audit trail
   * GET /api/debug/cache/audit?limit=100&operation=get&userId=123
   */
  static async getCacheAuditTrail(req: Request, res: Response): Promise<void> {
    try {
      const {
        limit = '100',
        operation,
        cacheType,
        userId,
        sessionId,
        success,
        since
      } = req.query;

      const filters: any = {};
      if (operation) filters.operation = operation;
      if (cacheType) filters.cacheType = cacheType;
      if (userId) filters.userId = userId;
      if (sessionId) filters.sessionId = sessionId;
      if (success !== undefined) filters.success = success === 'true';
      if (since) filters.since = since;

      const auditTrail = Object.keys(filters).length > 0
        ? SessionService.getCacheAuditTrailFiltered(filters, parseInt(limit as string))
        : SessionService.getCacheAuditTrail(parseInt(limit as string));

      logger.debug('Cache audit trail requested', {
        filters,
        limit: parseInt(limit as string),
        resultCount: auditTrail.length
      });

      res.json({
        success: true,
        data: {
          entries: auditTrail,
          filters,
          totalReturned: auditTrail.length
        }
      });
    } catch (error: any) {
      logger.error(`Error getting cache audit trail: ${error.message}`);
      res.status(500).json({
        success: false,
        error: 'Failed to retrieve cache audit trail'
      });
    }
  }

  /**
   * Get cache health report
   * GET /api/debug/cache/health
   */
  static async getCacheHealthReport(req: Request, res: Response): Promise<void> {
    try {
      const healthReport = SessionService.generateCacheHealthReport();
      
      logger.info('Cache health check performed', {
        status: healthReport.status,
        issueCount: healthReport.issues.length,
        recommendationCount: healthReport.recommendations.length
      });

      res.json({
        success: true,
        data: healthReport
      });
    } catch (error: any) {
      logger.error(`Error generating cache health report: ${error.message}`);
      res.status(500).json({
        success: false,
        error: 'Failed to generate cache health report'
      });
    }
  }

  /**
   * Reset cache performance metrics
   * POST /api/debug/cache/reset-metrics
   */
  static async resetCacheMetrics(req: Request, res: Response): Promise<void> {
    try {
      SessionService.resetCacheMetrics();
      
      logger.info('Cache metrics reset', {
        requestedBy: req.headers['user-agent'],
        timestamp: new Date().toISOString()
      });

      res.json({
        success: true,
        message: 'Cache performance metrics have been reset'
      });
    } catch (error: any) {
      logger.error(`Error resetting cache metrics: ${error.message}`);
      res.status(500).json({
        success: false,
        error: 'Failed to reset cache metrics'
      });
    }
  }

  /**
   * Clear all caches (emergency use only)
   * POST /api/debug/cache/clear-all
   */
  static async clearAllCaches(req: Request, res: Response): Promise<void> {
    try {
      const beforeStats = SessionService.getCacheStats();
      
      SessionService.clearCache();
      
      const afterStats = SessionService.getCacheStats();
      
      logger.warn('All caches cleared via debug endpoint', {
        beforeStats: {
          sessionKeys: beforeStats.session.keys,
          authKeys: beforeStats.auth.keys
        },
        afterStats: {
          sessionKeys: afterStats.session.keys,
          authKeys: afterStats.auth.keys
        },
        requestedBy: req.headers['user-agent'],
        timestamp: new Date().toISOString()
      });

      res.json({
        success: true,
        message: 'All caches have been cleared',
        data: {
          before: beforeStats,
          after: afterStats
        }
      });
    } catch (error: any) {
      logger.error(`Error clearing all caches: ${error.message}`);
      res.status(500).json({
        success: false,
        error: 'Failed to clear all caches'
      });
    }
  }

  /**
   * Inspect specific cache key
   * GET /api/debug/cache/inspect/:keyType/:keyValue
   */
  static async inspectCacheKey(req: Request, res: Response): Promise<Response | void> {
    try {
      const { keyType, keyValue } = req.params;
      
      if (!keyType || !keyValue) {
        res.status(400).json({
          success: false,
          error: 'Key type and key value are required'
        });
        return;
      }

      // Generate cache keys based on type
      let keys: any = {};
      switch (keyType) {
        case 'token':
          keys = SessionService.generateCacheKeys(keyValue);
          break;
        case 'refresh':
          keys = SessionService.generateCacheKeys(undefined, keyValue);
          break;
        case 'user':
          keys = SessionService.generateCacheKeys(undefined, undefined, keyValue);
          break;
        default:
          res.status(400).json({
            success: false,
            error: 'Invalid key type. Use: token, refresh, or user'
          });
          return;
      }

      // Check cache for each generated key
      const cacheInspection = {
        keyType,
        keyValue,
        generatedKeys: keys,
        cacheContents: {} as any,
        found: false
      };

      // This is a simplified inspection - in a real implementation,
      // you'd need access to the actual cache instances
      const stats = SessionService.getCacheStats();
      
      logger.debug('Cache key inspection requested', {
        keyType,
        keyValue: keyValue.substring(0, 8) + '...',
        generatedKeys: Object.keys(keys)
      });

      res.json({
        success: true,
        data: {
          ...cacheInspection,
          cacheStats: stats,
          note: 'Cache contents inspection requires direct cache access'
        }
      });
    } catch (error: any) {
      logger.error(`Error inspecting cache key: ${error.message}`);
      res.status(500).json({
        success: false,
        error: 'Failed to inspect cache key'
      });
    }
  }

  /**
   * Get cache performance trends
   * GET /api/debug/cache/performance?hours=24
   */
  static async getCachePerformanceTrends(req: Request, res: Response): Promise<void> {
    try {
      const { hours = '1' } = req.query;
      const hoursBack = parseInt(hours as string);
      const since = new Date(Date.now() - (hoursBack * 60 * 60 * 1000)).toISOString();

      // Get audit trail for the specified time period
      const auditTrail = SessionService.getCacheAuditTrailFiltered({ since });
      
      // Analyze performance trends
      const trends = {
        timeRange: {
          since,
          hours: hoursBack,
          until: new Date().toISOString()
        },
        operations: {
          total: auditTrail.length,
          byType: {} as Record<string, number>,
          byCache: {} as Record<string, number>,
          successRate: 0,
          averageDuration: 0
        },
        performance: {
          fastestOperation: null as any,
          slowestOperation: null as any,
          errorOperations: [] as any[]
        }
      };

      // Analyze operations
      let totalDuration = 0;
      let successCount = 0;
      let fastestDuration = Infinity;
      let slowestDuration = 0;

      auditTrail.forEach(entry => {
        // Count by operation type
        trends.operations.byType[entry.operation] = 
          (trends.operations.byType[entry.operation] || 0) + 1;
        
        // Count by cache type
        trends.operations.byCache[entry.cacheType] = 
          (trends.operations.byCache[entry.cacheType] || 0) + 1;
        
        // Track success rate
        if (entry.success) successCount++;
        
        // Track duration statistics
        if (entry.duration) {
          totalDuration += entry.duration;
          
          if (entry.duration < fastestDuration) {
            fastestDuration = entry.duration;
            trends.performance.fastestOperation = entry;
          }
          
          if (entry.duration > slowestDuration) {
            slowestDuration = entry.duration;
            trends.performance.slowestOperation = entry;
          }
        }
        
        // Collect error operations
        if (!entry.success) {
          trends.performance.errorOperations.push(entry);
        }
      });

      trends.operations.successRate = auditTrail.length > 0 
        ? (successCount / auditTrail.length) * 100 
        : 0;
      
      trends.operations.averageDuration = auditTrail.length > 0 
        ? totalDuration / auditTrail.length 
        : 0;

      logger.debug('Cache performance trends requested', {
        hoursBack,
        totalOperations: auditTrail.length,
        successRate: trends.operations.successRate
      });

      res.json({
        success: true,
        data: trends
      });
    } catch (error: any) {
      logger.error(`Error getting cache performance trends: ${error.message}`);
      res.status(500).json({
        success: false,
        error: 'Failed to retrieve cache performance trends'
      });
    }
  }

  /**
   * Start cache monitoring
   * POST /api/debug/cache/monitoring/start
   */
  static async startMonitoring(req: Request, res: Response): Promise<void> {
    try {
      const { interval = 30000 } = req.body;
      
      cacheMonitor.startMonitoring(interval);
      
      logger.info('Cache monitoring started via debug endpoint', {
        interval,
        requestedBy: req.headers['user-agent']
      });

      res.json({
        success: true,
        message: `Cache monitoring started with ${interval}ms interval`
      });
    } catch (error: any) {
      logger.error(`Error starting cache monitoring: ${error.message}`);
      res.status(500).json({
        success: false,
        error: 'Failed to start cache monitoring'
      });
    }
  }

  /**
   * Stop cache monitoring
   * POST /api/debug/cache/monitoring/stop
   */
  static async stopMonitoring(req: Request, res: Response): Promise<void> {
    try {
      cacheMonitor.stopMonitoring();
      
      logger.info('Cache monitoring stopped via debug endpoint');

      res.json({
        success: true,
        message: 'Cache monitoring stopped'
      });
    } catch (error: any) {
      logger.error(`Error stopping cache monitoring: ${error.message}`);
      res.status(500).json({
        success: false,
        error: 'Failed to stop cache monitoring'
      });
    }
  }

  /**
   * Get monitoring status and alerts
   * GET /api/debug/cache/monitoring/status
   */
  static async getMonitoringStatus(req: Request, res: Response): Promise<void> {
    try {
      const status = cacheMonitor.getMonitoringStatus();
      const alerts = cacheMonitor.getAlerts(50);
      const report = cacheMonitor.generateMonitoringReport();

      res.json({
        success: true,
        data: {
          status,
          alerts,
          report
        }
      });
    } catch (error: any) {
      logger.error(`Error getting monitoring status: ${error.message}`);
      res.status(500).json({
        success: false,
        error: 'Failed to retrieve monitoring status'
      });
    }
  }

  /**
   * Get monitoring alerts with filtering
   * GET /api/debug/cache/monitoring/alerts
   */
  static async getMonitoringAlerts(req: Request, res: Response): Promise<void> {
    try {
      const {
        limit = '50',
        type,
        severity,
        since
      } = req.query;

      const filters: any = {};
      if (type) filters.type = type;
      if (severity) filters.severity = severity;
      if (since) filters.since = since;

      const alerts = Object.keys(filters).length > 0
        ? cacheMonitor.getAlertsFiltered(filters, parseInt(limit as string))
        : cacheMonitor.getAlerts(parseInt(limit as string));

      res.json({
        success: true,
        data: {
          alerts,
          filters,
          totalReturned: alerts.length
        }
      });
    } catch (error: any) {
      logger.error(`Error getting monitoring alerts: ${error.message}`);
      res.status(500).json({
        success: false,
        error: 'Failed to retrieve monitoring alerts'
      });
    }
  }

  /**
   * Clear monitoring alerts
   * POST /api/debug/cache/monitoring/clear-alerts
   */
  static async clearMonitoringAlerts(req: Request, res: Response): Promise<void> {
    try {
      cacheMonitor.clearAlerts();
      
      logger.info('Cache monitoring alerts cleared via debug endpoint');

      res.json({
        success: true,
        message: 'Monitoring alerts cleared'
      });
    } catch (error: any) {
      logger.error(`Error clearing monitoring alerts: ${error.message}`);
      res.status(500).json({
        success: false,
        error: 'Failed to clear monitoring alerts'
      });
    }
  }
}