import { EventEmitter } from "events";
import * as si from "systeminformation";
import pidusage from "pidusage";

export interface HealthIssue {
  type: "performance" | "memory" | "cpu" | "disk" | "network" | "cache" | "database";
  severity: "low" | "medium" | "high" | "critical";
  message: string;
  component: string;
  timestamp: Date;
  metrics?: Record<string, any>;
}

export interface HealthStatus {
  status: "healthy" | "warning" | "critical";
  hitRate: number;
  averageQueryTime: number;
  issues: HealthIssue[];
  uptime: number;
  version: string;
  timestamp: Date;
  systemMetrics: {
    cpu: {
      usage: number;
      cores: number;
      loadAverage: number[];
    };
    memory: {
      total: number;
      used: number;
      free: number;
      usage: number;
    };
    disk: {
      total: number;
      used: number;
      free: number;
      usage: number;
    };
  };
  processMetrics: {
    pid: number;
    cpu: number;
    memory: number;
    uptime: number;
  };
}

export interface HealthThresholds {
  cpu: {
    warning: number;
    critical: number;
  };
  memory: {
    warning: number;
    critical: number;
  };
  disk: {
    warning: number;
    critical: number;
  };
  responseTime: {
    warning: number;
    critical: number;
  };
  hitRate: {
    warning: number;
    critical: number;
  };
}

export class HealthService extends EventEmitter {
  private startTime: Date = new Date();
  private healthHistory: HealthStatus[] = [];
  private maxHistorySize = 1000;
  private monitoringInterval: NodeJS.Timeout | null = null;
  private thresholds: HealthThresholds = {
    cpu: { warning: 70, critical: 90 },
    memory: { warning: 80, critical: 95 },
    disk: { warning: 85, critical: 95 },
    responseTime: { warning: 500, critical: 2000 },
    hitRate: { warning: 80, critical: 60 },
  };

  constructor() {
    super();
    this.startMonitoring();
  }

  /**
   * Get comprehensive health status
   */
  async getHealthStatus(): Promise<HealthStatus> {
    const [systemMetrics, processMetrics] = await Promise.all([
      this.getSystemMetrics(),
      this.getProcessMetrics(),
    ]);

    const issues = await this.analyzeSystemHealth(systemMetrics, processMetrics);
    const status = this.determineOverallStatus(issues);

    const healthStatus: HealthStatus = {
      status,
      hitRate: await this.getCacheHitRate(),
      averageQueryTime: await this.getAverageQueryTime(),
      issues,
      uptime: Date.now() - this.startTime.getTime(),
      version: process.env.npm_package_version || "1.0.0",
      timestamp: new Date(),
      systemMetrics,
      processMetrics,
    };

    // Store in history
    this.healthHistory.push(healthStatus);
    if (this.healthHistory.length > this.maxHistorySize) {
      this.healthHistory.shift();
    }

    // Emit health status update
    this.emit("health:updated", healthStatus);

    return healthStatus;
  }

  /**
   * Analyze system health and identify issues
   */
  private async analyzeSystemHealth(
    systemMetrics: HealthStatus["systemMetrics"],
    processMetrics: HealthStatus["processMetrics"],
  ): Promise<HealthIssue[]> {
    const issues: HealthIssue[] = [];

    // CPU checks
    if (systemMetrics.cpu.usage > this.thresholds.cpu.critical) {
      issues.push({
        type: "cpu",
        severity: "critical",
        message: `Critical CPU usage: ${systemMetrics.cpu.usage.toFixed(1)}%`,
        component: "system",
        timestamp: new Date(),
        metrics: { usage: systemMetrics.cpu.usage },
      });
    } else if (systemMetrics.cpu.usage > this.thresholds.cpu.warning) {
      issues.push({
        type: "cpu",
        severity: "medium",
        message: `High CPU usage: ${systemMetrics.cpu.usage.toFixed(1)}%`,
        component: "system",
        timestamp: new Date(),
        metrics: { usage: systemMetrics.cpu.usage },
      });
    }

    // Memory checks
    if (systemMetrics.memory.usage > this.thresholds.memory.critical) {
      issues.push({
        type: "memory",
        severity: "critical",
        message: `Critical memory usage: ${systemMetrics.memory.usage.toFixed(1)}%`,
        component: "system",
        timestamp: new Date(),
        metrics: { usage: systemMetrics.memory.usage, used: systemMetrics.memory.used },
      });
    } else if (systemMetrics.memory.usage > this.thresholds.memory.warning) {
      issues.push({
        type: "memory",
        severity: "medium",
        message: `High memory usage: ${systemMetrics.memory.usage.toFixed(1)}%`,
        component: "system",
        timestamp: new Date(),
        metrics: { usage: systemMetrics.memory.usage, used: systemMetrics.memory.used },
      });
    }

    // Disk checks
    if (systemMetrics.disk.usage > this.thresholds.disk.critical) {
      issues.push({
        type: "disk",
        severity: "critical",
        message: `Critical disk usage: ${systemMetrics.disk.usage.toFixed(1)}%`,
        component: "system",
        timestamp: new Date(),
        metrics: { usage: systemMetrics.disk.usage, free: systemMetrics.disk.free },
      });
    } else if (systemMetrics.disk.usage > this.thresholds.disk.warning) {
      issues.push({
        type: "disk",
        severity: "medium",
        message: `High disk usage: ${systemMetrics.disk.usage.toFixed(1)}%`,
        component: "system",
        timestamp: new Date(),
        metrics: { usage: systemMetrics.disk.usage, free: systemMetrics.disk.free },
      });
    }

    // Process-specific checks
    if (processMetrics.cpu > this.thresholds.cpu.critical) {
      issues.push({
        type: "performance",
        severity: "high",
        message: `High process CPU usage: ${processMetrics.cpu.toFixed(1)}%`,
        component: "application",
        timestamp: new Date(),
        metrics: { cpu: processMetrics.cpu },
      });
    }

    // Response time checks
    const avgQueryTime = await this.getAverageQueryTime();
    if (avgQueryTime > this.thresholds.responseTime.critical) {
      issues.push({
        type: "performance",
        severity: "high",
        message: `Critical response time: ${avgQueryTime.toFixed(0)}ms`,
        component: "application",
        timestamp: new Date(),
        metrics: { responseTime: avgQueryTime },
      });
    } else if (avgQueryTime > this.thresholds.responseTime.warning) {
      issues.push({
        type: "performance",
        severity: "medium",
        message: `Slow response time: ${avgQueryTime.toFixed(0)}ms`,
        component: "application",
        timestamp: new Date(),
        metrics: { responseTime: avgQueryTime },
      });
    }

    // Cache hit rate checks
    const hitRate = await this.getCacheHitRate();
    if (hitRate < this.thresholds.hitRate.critical) {
      issues.push({
        type: "cache",
        severity: "medium",
        message: `Low cache hit rate: ${hitRate.toFixed(1)}%`,
        component: "cache",
        timestamp: new Date(),
        metrics: { hitRate },
      });
    }

    return issues;
  }

  /**
   * Get system metrics using systeminformation
   */
  private async getSystemMetrics(): Promise<HealthStatus["systemMetrics"]> {
    const [cpu, mem, disk] = await Promise.all([si.currentLoad(), si.mem(), si.fsSize()]);

    // Find a valid disk with actual size (skip phantom drives like D: with 0 size)
    // Prefer the disk where the app is running (based on cwd), otherwise use first valid disk
    const appDrive = process.cwd().charAt(0).toUpperCase() + ":";
    const validDisks = disk.filter((d) => d.size > 0);
    const mainDisk = validDisks.find((d) => d.mount.toUpperCase().startsWith(appDrive))
      || validDisks[0]
      || { size: 1, used: 0, available: 1 }; // Fallback to avoid division by zero

    return {
      cpu: {
        usage: cpu.currentLoad,
        cores: cpu.cpus?.length || 0,
        loadAverage: Array.isArray(cpu.avgLoad) ? cpu.avgLoad : [],
      },
      memory: {
        total: mem.total,
        used: mem.used,
        free: mem.free,
        usage: (mem.used / mem.total) * 100,
      },
      disk: {
        total: mainDisk.size,
        used: mainDisk.used,
        free: mainDisk.available,
        usage: (mainDisk.used / mainDisk.size) * 100,
      },
    };
  }

  /**
   * Get process metrics using pidusage
   */
  private async getProcessMetrics(): Promise<HealthStatus["processMetrics"]> {
    try {
      const stats = await pidusage(process.pid);
      return {
        pid: process.pid,
        cpu: stats.cpu || 0,
        memory: stats.memory || 0,
        uptime: process.uptime() * 1000, // Convert to milliseconds
      };
    } catch (error) {
      console.error("Failed to get process metrics:", error);
      return {
        pid: process.pid,
        cpu: 0,
        memory: 0,
        uptime: process.uptime() * 1000,
      };
    }
  }

  /**
   * Get cache hit rate (mock implementation - integrate with your cache service)
   */
  private async getCacheHitRate(): Promise<number> {
    // This should be integrated with your actual cache service
    // For now, returning a mock value
    return 85.5;
  }

  /**
   * Get average query time (mock implementation - integrate with your metrics)
   */
  private async getAverageQueryTime(): Promise<number> {
    // This should be integrated with your actual metrics collection
    // For now, returning a mock value
    return 250;
  }

  /**
   * Determine overall health status based on issues
   */
  private determineOverallStatus(issues: HealthIssue[]): "healthy" | "warning" | "critical" {
    const criticalIssues = issues.filter((issue) => issue.severity === "critical");
    const highIssues = issues.filter((issue) => issue.severity === "high");

    if (criticalIssues.length > 0) {
      return "critical";
    } else if (highIssues.length > 0 || issues.length > 5) {
      return "warning";
    } else {
      return "healthy";
    }
  }

  /**
   * Get health trends over time
   */
  getHealthTrends(hours: number = 24): Array<{
    timestamp: Date;
    status: "healthy" | "warning" | "critical";
    issueCount: number;
    cpuUsage: number;
    memoryUsage: number;
  }> {
    const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000);
    const relevantHistory = this.healthHistory.filter((status) => status.timestamp >= cutoff);

    return relevantHistory.map((status) => ({
      timestamp: status.timestamp,
      status: status.status,
      issueCount: status.issues.length,
      cpuUsage: status.systemMetrics.cpu.usage,
      memoryUsage: status.systemMetrics.memory.usage,
    }));
  }

  /**
   * Get health recommendations based on current issues
   */
  getHealthRecommendations(issues: HealthIssue[]): Array<{
    category: "performance" | "resources" | "monitoring";
    priority: "high" | "medium" | "low";
    recommendation: string;
  }> {
    const recommendations = [];

    const cpuIssues = issues.filter((i) => i.type === "cpu");
    const memoryIssues = issues.filter((i) => i.type === "memory");
    const performanceIssues = issues.filter((i) => i.type === "performance");

    if (cpuIssues.length > 0) {
      recommendations.push({
        category: "performance" as const,
        priority: "high" as const,
        recommendation: "Consider scaling horizontally or optimizing CPU-intensive operations",
      });
    }

    if (memoryIssues.length > 0) {
      recommendations.push({
        category: "resources" as const,
        priority: "high" as const,
        recommendation: "Monitor for memory leaks and consider increasing available memory",
      });
    }

    if (performanceIssues.length > 0) {
      recommendations.push({
        category: "performance" as const,
        priority: "medium" as const,
        recommendation: "Profile slow endpoints and optimize database queries",
      });
    }

    if (issues.length === 0) {
      recommendations.push({
        category: "monitoring" as const,
        priority: "low" as const,
        recommendation: "System is healthy - continue monitoring",
      });
    }

    return recommendations;
  }

  /**
   * Update health thresholds
   */
  updateThresholds(newThresholds: Partial<HealthThresholds>): void {
    this.thresholds = { ...this.thresholds, ...newThresholds };
    this.emit("health:thresholds-updated", this.thresholds);
  }

  /**
   * Start continuous health monitoring
   */
  private startMonitoring(): void {
    // Monitor health every 30 seconds
    this.monitoringInterval = setInterval(async () => {
      try {
        await this.getHealthStatus();
      } catch (error) {
        console.error("Health monitoring error:", error);
        this.emit("health:error", error);
      }
    }, 30000);
  }

  /**
   * Stop health monitoring
   */
  stopMonitoring(): void {
    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval);
    }
  }

  /**
   * Clear health history
   */
  clearHistory(): void {
    this.healthHistory = [];
    this.emit("health:history-cleared");
  }

  /**
   * Cleanup resources
   */
  destroy(): void {
    this.stopMonitoring();
    this.removeAllListeners();
  }
}

// Singleton instance
export const healthService = new HealthService();
