/**
 * Cache Monitoring Utility
 * Provides real-time cache monitoring and alerting capabilities
 */

import { SessionService } from "../services/sessionService.js";
import logger from "../config/logger.js";

export interface CacheAlert {
  id: string;
  type: 'performance' | 'capacity' | 'error' | 'health';
  severity: 'low' | 'medium' | 'high' | 'critical';
  message: string;
  timestamp: string;
  metadata?: any;
}

export class CacheMonitor {
  private static instance: CacheMonitor;
  private alerts: CacheAlert[] = [];
  private isMonitoring = false;
  private monitoringInterval?: NodeJS.Timeout;
  private readonly maxAlerts = 100;

  private constructor() {}

  static getInstance(): CacheMonitor {
    if (!CacheMonitor.instance) {
      CacheMonitor.instance = new CacheMonitor();
    }
    return CacheMonitor.instance;
  }

  /**
   * Start cache monitoring
   */
  startMonitoring(intervalMs: number = 30000): void {
    if (this.isMonitoring) {
      logger.warn('Cache monitoring is already running');
      return;
    }

    this.isMonitoring = true;
    logger.info(`Starting cache monitoring with ${intervalMs}ms interval`);

    this.monitoringInterval = setInterval(() => {
      this.performHealthCheck();
    }, intervalMs);

    // Perform initial health check
    this.performHealthCheck();
  }

  /**
   * Stop cache monitoring
   */
  stopMonitoring(): void {
    if (!this.isMonitoring) {
      return;
    }

    this.isMonitoring = false;
    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval);
      this.monitoringInterval = undefined;
    }

    logger.info('Cache monitoring stopped');
  }

  /**
   * Perform comprehensive health check
   */
  private performHealthCheck(): void {
    try {
      const healthReport = SessionService.getCacheStats(); // Use simplified method
      const stats = SessionService.getCacheStats();

      // Check for critical issues
      if (healthReport.status === 'healthy') {
        this.addAlert({
          type: 'health',
          severity: 'critical',
          message: `Cache health is critical: ${healthReport.issues.join(', ')}`,
          metadata: { healthReport, stats }
        });
      } else if (healthReport.status === 'warning') {
        this.addAlert({
          type: 'health',
          severity: 'medium',
          message: `Cache health warning: ${healthReport.issues.join(', ')}`,
          metadata: { healthReport, stats }
        });
      }

      // Check performance metrics
      this.checkPerformanceMetrics(healthReport.metrics);

      // Check cache capacity
      this.checkCacheCapacity(stats);

      // Check error rates
      this.checkErrorRates(healthReport.metrics);

      logger.debug('Cache health check completed', {
        status: healthReport.status,
        issues: healthReport.issues.length,
        alerts: this.alerts.length
      });

    } catch (error: any) {
      this.addAlert({
        type: 'error',
        severity: 'high',
        message: `Cache monitoring error: ${error.message}`,
        metadata: { error: error.message, stack: error.stack }
      });

      logger.error(`Cache monitoring error: ${error.message}`);
    }
  }

  /**
   * Check performance metrics for issues
   */
  private checkPerformanceMetrics(metrics: any): void {
    // Check hit rate
    if (metrics.hitRate < 30) {
      this.addAlert({
        type: 'performance',
        severity: 'high',
        message: `Very low cache hit rate: ${metrics.hitRate.toFixed(2)}%`,
        metadata: { hitRate: metrics.hitRate, threshold: 30 }
      });
    } else if (metrics.hitRate < 50) {
      this.addAlert({
        type: 'performance',
        severity: 'medium',
        message: `Low cache hit rate: ${metrics.hitRate.toFixed(2)}%`,
        metadata: { hitRate: metrics.hitRate, threshold: 50 }
      });
    }

    // Check response time
    if (metrics.averageResponseTime > 200) {
      this.addAlert({
        type: 'performance',
        severity: 'high',
        message: `High average response time: ${metrics.averageResponseTime.toFixed(2)}ms`,
        metadata: { responseTime: metrics.averageResponseTime, threshold: 200 }
      });
    } else if (metrics.averageResponseTime > 100) {
      this.addAlert({
        type: 'performance',
        severity: 'medium',
        message: `Elevated response time: ${metrics.averageResponseTime.toFixed(2)}ms`,
        metadata: { responseTime: metrics.averageResponseTime, threshold: 100 }
      });
    }
  }

  /**
   * Check cache capacity for issues
   */
  private checkCacheCapacity(stats: any): void {
    const sessionCacheSize = stats.session.keys;
    const authCacheSize = stats.auth.keys;

    // Check session cache capacity (max 10000)
    if (sessionCacheSize > 9000) {
      this.addAlert({
        type: 'capacity',
        severity: 'critical',
        message: `Session cache near capacity: ${sessionCacheSize}/10000`,
        metadata: { currentSize: sessionCacheSize, maxSize: 10000, utilization: (sessionCacheSize / 10000) * 100 }
      });
    } else if (sessionCacheSize > 8000) {
      this.addAlert({
        type: 'capacity',
        severity: 'high',
        message: `Session cache high utilization: ${sessionCacheSize}/10000`,
        metadata: { currentSize: sessionCacheSize, maxSize: 10000, utilization: (sessionCacheSize / 10000) * 100 }
      });
    }

    // Check auth cache capacity (max 5000)
    if (authCacheSize > 4500) {
      this.addAlert({
        type: 'capacity',
        severity: 'critical',
        message: `Auth cache near capacity: ${authCacheSize}/5000`,
        metadata: { currentSize: authCacheSize, maxSize: 5000, utilization: (authCacheSize / 5000) * 100 }
      });
    } else if (authCacheSize > 4000) {
      this.addAlert({
        type: 'capacity',
        severity: 'high',
        message: `Auth cache high utilization: ${authCacheSize}/5000`,
        metadata: { currentSize: authCacheSize, maxSize: 5000, utilization: (authCacheSize / 5000) * 100 }
      });
    }
  }

  /**
   * Check error rates for issues
   */
  private checkErrorRates(metrics: any): void {
    if (metrics.errorRate > 10) {
      this.addAlert({
        type: 'error',
        severity: 'critical',
        message: `Very high cache error rate: ${metrics.errorRate.toFixed(2)}%`,
        metadata: { errorRate: metrics.errorRate, threshold: 10 }
      });
    } else if (metrics.errorRate > 5) {
      this.addAlert({
        type: 'error',
        severity: 'high',
        message: `High cache error rate: ${metrics.errorRate.toFixed(2)}%`,
        metadata: { errorRate: metrics.errorRate, threshold: 5 }
      });
    } else if (metrics.errorRate > 2) {
      this.addAlert({
        type: 'error',
        severity: 'medium',
        message: `Elevated cache error rate: ${metrics.errorRate.toFixed(2)}%`,
        metadata: { errorRate: metrics.errorRate, threshold: 2 }
      });
    }
  }

  /**
   * Add alert to the monitoring system
   */
  private addAlert(alert: Omit<CacheAlert, 'id' | 'timestamp'>): void {
    const newAlert: CacheAlert = {
      ...alert,
      id: `alert_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      timestamp: new Date().toISOString()
    };

    this.alerts.push(newAlert);

    // Keep alerts list manageable
    if (this.alerts.length > this.maxAlerts) {
      this.alerts.shift();
    }

    // Log alert based on severity
    const logMessage = `Cache Alert [${alert.severity.toUpperCase()}]: ${alert.message}`;
    switch (alert.severity) {
      case 'critical':
        logger.error(logMessage, alert.metadata);
        break;
      case 'high':
        logger.warn(logMessage, alert.metadata);
        break;
      case 'medium':
        logger.info(logMessage, alert.metadata);
        break;
      case 'low':
        logger.debug(logMessage, alert.metadata);
        break;
    }
  }

  /**
   * Get recent alerts
   */
  getAlerts(limit: number = 50): CacheAlert[] {
    return this.alerts.slice(-limit);
  }

  /**
   * Get alerts filtered by criteria
   */
  getAlertsFiltered(filters: {
    type?: string;
    severity?: string;
    since?: string;
  }, limit: number = 50): CacheAlert[] {
    let filtered = this.alerts;

    if (filters.type) {
      filtered = filtered.filter(alert => alert.type === filters.type);
    }
    if (filters.severity) {
      filtered = filtered.filter(alert => alert.severity === filters.severity);
    }
    if (filters.since) {
      const sinceDate = new Date(filters.since);
      filtered = filtered.filter(alert => new Date(alert.timestamp) >= sinceDate);
    }

    return filtered.slice(-limit);
  }

  /**
   * Clear all alerts
   */
  clearAlerts(): void {
    const clearedCount = this.alerts.length;
    this.alerts = [];
    logger.info(`Cleared ${clearedCount} cache alerts`);
  }

  /**
   * Get monitoring status
   */
  getMonitoringStatus(): {
    isMonitoring: boolean;
    alertCount: number;
    criticalAlerts: number;
    highAlerts: number;
    lastCheck?: string;
  } {
    const criticalAlerts = this.alerts.filter(a => a.severity === 'critical').length;
    const highAlerts = this.alerts.filter(a => a.severity === 'high').length;
    const lastAlert = this.alerts.length > 0 ? this.alerts[this.alerts.length - 1] : null;

    return {
      isMonitoring: this.isMonitoring,
      alertCount: this.alerts.length,
      criticalAlerts,
      highAlerts,
      lastCheck: lastAlert?.timestamp
    };
  }

  /**
   * Generate monitoring report
   */
  generateMonitoringReport(): {
    status: string;
    summary: {
      totalAlerts: number;
      alertsBySeverity: Record<string, number>;
      alertsByType: Record<string, number>;
      recentTrends: string[];
    };
    recommendations: string[];
  } {
    const alertsBySeverity: Record<string, number> = {};
    const alertsByType: Record<string, number> = {};
    const recentTrends: string[] = [];

    this.alerts.forEach(alert => {
      alertsBySeverity[alert.severity] = (alertsBySeverity[alert.severity] || 0) + 1;
      alertsByType[alert.type] = (alertsByType[alert.type] || 0) + 1;
    });

    // Analyze recent trends (last hour)
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const recentAlerts = this.alerts.filter(alert => new Date(alert.timestamp) >= oneHourAgo);
    
    if (recentAlerts.length > 10) {
      recentTrends.push('High alert frequency in the last hour');
    }
    
    const recentCritical = recentAlerts.filter(a => a.severity === 'critical').length;
    if (recentCritical > 0) {
      recentTrends.push(`${recentCritical} critical alerts in the last hour`);
    }

    // Generate recommendations
    const recommendations: string[] = [];
    
    if (alertsBySeverity.critical > 0) {
      recommendations.push('Immediate attention required for critical cache issues');
    }
    if (alertsByType.performance > 5) {
      recommendations.push('Consider cache optimization or infrastructure scaling');
    }
    if (alertsByType.capacity > 3) {
      recommendations.push('Review cache TTL settings and implement cleanup strategies');
    }
    if (alertsByType.error > 5) {
      recommendations.push('Investigate cache operation errors and improve error handling');
    }

    const status = alertsBySeverity.critical > 0 ? 'critical' :
                   alertsBySeverity.high > 0 ? 'warning' : 'healthy';

    return {
      status,
      summary: {
        totalAlerts: this.alerts.length,
        alertsBySeverity,
        alertsByType,
        recentTrends
      },
      recommendations
    };
  }
}

// Export singleton instance
export const cacheMonitor = CacheMonitor.getInstance();