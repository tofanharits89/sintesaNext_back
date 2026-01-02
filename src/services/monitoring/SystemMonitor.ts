import { EventEmitter } from "events";
import * as si from "systeminformation";
import pidusage from "pidusage";
import logger from "../../config/logger.js";

export interface SystemMetrics {
  timestamp: Date;
  cpu: {
    usage: number;
    cores: number;
    loadAverage: number[];
    speed: number;
    manufacturer: string;
    brand: string;
  };
  memory: {
    total: number;
    used: number;
    free: number;
    available: number;
    usage: number;
    swapTotal: number;
    swapUsed: number;
    swapFree: number;
  };
  disk: {
    total: number;
    used: number;
    free: number;
    usage: number;
    device: string;
    filesystem: string;
    mount: string;
  }[];
  network: {
    interface: string;
    rx_bytes: number;
    tx_bytes: number;
    rx_sec: number;
    tx_sec: number;
  }[];
  temperature: {
    main: number;
    max: number;
    cpu: number[];
    gpu?: number;
  };
  uptime: number;
  processes: number;
}

export interface ProcessMetrics {
  pid: number;
  ppid: number;
  name: string;
  cpu: number;
  memory: number;
  memoryPercent: number;
  uptime: number;
  threads: number;
  handles: number;
  priority: number;
  status: string;
  user: string;
  command: string;
  timestamp: Date;
}

export interface PerformanceAlert {
  type: "cpu" | "memory" | "disk" | "network" | "temperature" | "process";
  severity: "low" | "medium" | "high" | "critical";
  message: string;
  value: number;
  threshold: number;
  component: string;
  timestamp: Date;
  recommendations: string[];
}

export class SystemMonitor extends EventEmitter {
  private monitoringInterval: NodeJS.Timeout | null = null;
  private isMonitoring = false;
  private metricsHistory: SystemMetrics[] = [];
  private maxHistorySize = 1440; // 24 hours of 1-minute data
  private thresholds = {
    cpu: { warning: 70, critical: 90 },
    memory: { warning: 80, critical: 95 },
    disk: { warning: 85, critical: 95 },
    temperature: { warning: 70, critical: 85 },
    responseTime: { warning: 1000, critical: 3000 },
  };
  private lastNetworkStats: any = {};
  private networkCheckInterval = 5000; // 5 seconds
  private networkInterval: NodeJS.Timeout | null = null;
  // Cached last metrics sample for low-cost access
  private lastMetrics: SystemMetrics | null = null;
  private lastMetricsAt: number = 0;

  constructor() {
    super();
    this.initializeNetworkMonitoring();
  }

  /**
   * Start continuous system monitoring
   */
  async startMonitoring(intervalMs: number = 30000): Promise<void> {
    if (this.isMonitoring) {
      logger.debug("[System] Monitoring already running");
      return;
    }

    this.isMonitoring = true;
    logger.info(`[System] Monitoring started (interval: ${intervalMs}ms)`);

    // Initial collection
    await this.collectSystemMetrics();

    // Set up periodic collection
    this.monitoringInterval = setInterval(async () => {
      try {
        await this.collectSystemMetrics();
      } catch (error) {
        logger.error("[System] Monitoring error", { error });
        this.emit("monitoring:error", error);
      }
    }, intervalMs);

    this.emit("monitoring:started");
  }

  /**
   * Stop system monitoring
   */
  stopMonitoring(): void {
    if (!this.isMonitoring) {
      return;
    }

    this.isMonitoring = false;

    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval);
    }

    if (this.networkInterval) {
      clearInterval(this.networkInterval);
    }

    logger.info("[System] Monitoring stopped");
    this.emit("monitoring:stopped");
  }

  /**
   * Get current system metrics
   */
  async getCurrentSystemMetrics(): Promise<SystemMetrics> {
    const [cpu, mem, diskStats, networkStats, temp, osInfo, processes] = await Promise.all([
      si.currentLoad(),
      si.mem(),
      si.fsSize(),
      si.networkStats(),
      si.cpuTemperature(),
      si.osInfo(),
      si.processes(),
    ]);

    // Get CPU info
    const cpuInfo = await si.cpu();

    // Process network stats to calculate rates
    const networkInterfaces = this.processNetworkStats(networkStats);

    // Format disk information - filter out invalid/phantom drives (0 size or NaN usage)
    // Also exclude optical drives (CDFS, UDF) which have fixed capacity and trigger false alerts
    const excludedFilesystems = ["cdfs", "udf", "iso9660"];
    const diskInfo = diskStats
      .filter((disk) => disk.size > 0) // Skip drives with no size (phantom drives)
      .filter((disk) => !excludedFilesystems.includes(disk.type.toLowerCase())) // Skip optical drives
      .map((disk) => ({
        total: disk.size,
        used: disk.used,
        free: disk.available,
        usage: (disk.used / disk.size) * 100,
        device: disk.fs,
        filesystem: disk.type,
        mount: disk.mount,
      }))
      .filter((disk) => !isNaN(disk.usage) && isFinite(disk.usage)); // Extra safety for edge cases

    // Get temperature information
    const temperatureInfo = this.processTemperatureData(temp);

    return {
      timestamp: new Date(),
      cpu: {
        usage: cpu.currentLoad,
        cores: cpu.cpus?.length || 0,
        loadAverage: Array.isArray(cpu.avgLoad) ? cpu.avgLoad : [],
        speed: cpuInfo.speed,
        manufacturer: cpuInfo.manufacturer,
        brand: cpuInfo.brand,
      },
      memory: {
        total: mem.total,
        used: mem.used,
        free: mem.free,
        available: mem.available,
        usage: (mem.used / mem.total) * 100,
        swapTotal: mem.swaptotal,
        swapUsed: mem.swapused,
        swapFree: mem.swapfree,
      },
      disk: diskInfo,
      network: networkInterfaces,
      temperature: temperatureInfo,
      uptime: (osInfo as any).uptime || 0,
      processes: processes.all,
    };
  }

  /**
   * Get process metrics for specific PID
   */
  async getProcessMetrics(pid: number = process.pid): Promise<ProcessMetrics> {
    try {
      const [stats, processes] = await Promise.all([pidusage(pid), si.processes()]);

      // Find the process in the list
      const processList = processes.list;
      const processInfo = processList.find((p: any) => p.pid === pid);

      if (!processInfo) {
        throw new Error(`Process with PID ${pid} not found`);
      }

      return {
        pid: stats.pid,
        ppid: (processInfo as any).ppid || 0,
        name: processInfo.name || "unknown",
        cpu: stats.cpu || 0,
        memory: stats.memory || 0,
        memoryPercent: ((stats.memory || 0) / (1024 * 1024 * 1024)) * 100, // Convert GB to percentage estimate
        uptime: (processInfo as any).started ? Date.now() - (processInfo as any).started : 0,
        threads: (processInfo as any).threads || 0,
        handles: (processInfo as any).handles || 0,
        priority: (processInfo as any).priority || 0,
        status: processInfo.state || "unknown",
        user: (processInfo as any).user || "unknown",
        command: (processInfo as any).command || processInfo.name || "unknown",
        timestamp: new Date(),
      };
    } catch (error) {
      logger.error("[System] Process metrics error", { pid, error });
      throw error;
    }
  }

  /**
   * Get top processes by CPU usage
   */
  async getTopProcesses(limit: number = 10): Promise<ProcessMetrics[]> {
    try {
      const processes = await si.processes();
      const processList = processes.list;

      // Get detailed metrics for top processes
      const topPids = processList
        .sort((a: any, b: any) => (b.pcpu || 0) - (a.pcpu || 0))
        .slice(0, limit)
        .map((p: any) => p.pid);

      const processMetrics = await Promise.all(
        topPids.map((pid) => this.getProcessMetrics(pid).catch(() => null)),
      );

      return processMetrics.filter(Boolean) as ProcessMetrics[];
    } catch (error) {
      logger.error("[System] Top processes error", { error });
      return [];
    }
  }

  /**
   * Get system performance alerts
   */
  async getPerformanceAlerts(): Promise<PerformanceAlert[]> {
    const metrics = await this.getCurrentSystemMetrics();
    const alerts: PerformanceAlert[] = [];

    // CPU alerts
    if (metrics.cpu.usage > this.thresholds.cpu.critical) {
      alerts.push({
        type: "cpu",
        severity: "critical",
        message: `Critical CPU usage: ${metrics.cpu.usage.toFixed(1)}%`,
        value: metrics.cpu.usage,
        threshold: this.thresholds.cpu.critical,
        component: "CPU",
        timestamp: new Date(),
        recommendations: [
          "Check for CPU-intensive processes",
          "Consider scaling horizontally",
          "Optimize application code",
        ],
      });
    } else if (metrics.cpu.usage > this.thresholds.cpu.warning) {
      alerts.push({
        type: "cpu",
        severity: "medium",
        message: `High CPU usage: ${metrics.cpu.usage.toFixed(1)}%`,
        value: metrics.cpu.usage,
        threshold: this.thresholds.cpu.warning,
        component: "CPU",
        timestamp: new Date(),
        recommendations: ["Monitor CPU usage trends", "Check for inefficient processes"],
      });
    }

    // Memory alerts
    if (metrics.memory.usage > this.thresholds.memory.critical) {
      alerts.push({
        type: "memory",
        severity: "critical",
        message: `Critical memory usage: ${metrics.memory.usage.toFixed(1)}%`,
        value: metrics.memory.usage,
        threshold: this.thresholds.memory.critical,
        component: "Memory",
        timestamp: new Date(),
        recommendations: [
          "Check for memory leaks",
          "Restart application if needed",
          "Consider increasing available memory",
        ],
      });
    } else if (metrics.memory.usage > this.thresholds.memory.warning) {
      alerts.push({
        type: "memory",
        severity: "medium",
        message: `High memory usage: ${metrics.memory.usage.toFixed(1)}%`,
        value: metrics.memory.usage,
        threshold: this.thresholds.memory.warning,
        component: "Memory",
        timestamp: new Date(),
        recommendations: ["Monitor memory usage trends", "Check for memory-intensive operations"],
      });
    }

    // Disk alerts
    const criticalDisk = metrics.disk.find((d) => d.usage > this.thresholds.disk.critical);
    if (criticalDisk) {
      alerts.push({
        type: "disk",
        severity: "critical",
        message: `Critical disk usage on ${criticalDisk.mount}: ${criticalDisk.usage.toFixed(1)}%`,
        value: criticalDisk.usage,
        threshold: this.thresholds.disk.critical,
        component: `Disk (${criticalDisk.mount})`,
        timestamp: new Date(),
        recommendations: [
          "Clean up unnecessary files",
          "Archive old data",
          "Consider disk expansion",
        ],
      });
    }

    const warningDisk = metrics.disk.find(
      (d) => d.usage > this.thresholds.disk.warning && d.usage <= this.thresholds.disk.critical,
    );
    if (warningDisk) {
      alerts.push({
        type: "disk",
        severity: "medium",
        message: `High disk usage on ${warningDisk.mount}: ${warningDisk.usage.toFixed(1)}%`,
        value: warningDisk.usage,
        threshold: this.thresholds.disk.warning,
        component: `Disk (${warningDisk.mount})`,
        timestamp: new Date(),
        recommendations: ["Monitor disk usage trends", "Plan for disk cleanup"],
      });
    }

    // Temperature alerts
    if (metrics.temperature.main > this.thresholds.temperature.critical) {
      alerts.push({
        type: "temperature",
        severity: "critical",
        message: `Critical system temperature: ${metrics.temperature.main.toFixed(1)}°C`,
        value: metrics.temperature.main,
        threshold: this.thresholds.temperature.critical,
        component: "Temperature",
        timestamp: new Date(),
        recommendations: [
          "Check cooling system",
          "Ensure proper ventilation",
          "Reduce system load",
        ],
      });
    } else if (metrics.temperature.main > this.thresholds.temperature.warning) {
      alerts.push({
        type: "temperature",
        severity: "medium",
        message: `High system temperature: ${metrics.temperature.main.toFixed(1)}°C`,
        value: metrics.temperature.main,
        threshold: this.thresholds.temperature.warning,
        component: "Temperature",
        timestamp: new Date(),
        recommendations: ["Monitor temperature trends", "Check for blocked vents"],
      });
    }

    return alerts;
  }

  /**
   * Get the last collected system metrics if fresh
   */
  getLastMetrics(maxAgeMs: number = 60000): SystemMetrics | null {
    if (this.lastMetrics && Date.now() - this.lastMetricsAt <= maxAgeMs) {
      return this.lastMetrics;
    }
    return null;
  }

  /**
   * Get system metrics history
   */
  getMetricsHistory(hours: number = 24): SystemMetrics[] {
    const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000);
    return this.metricsHistory.filter((metric) => metric.timestamp >= cutoff);
  }

  /**
   * Get system resource trends
   */
  getResourceTrends(hours: number = 24): {
    cpu: Array<{ timestamp: Date; usage: number }>;
    memory: Array<{ timestamp: Date; usage: number }>;
    disk: Array<{ timestamp: Date; usage: number }>;
  } {
    const history = this.getMetricsHistory(hours);

    return {
      cpu: history.map((m) => ({ timestamp: m.timestamp, usage: m.cpu.usage })),
      memory: history.map((m) => ({ timestamp: m.timestamp, usage: m.memory.usage })),
      disk: history.map((m) => ({
        timestamp: m.timestamp,
        usage: m.disk.length > 0 ? m.disk[0].usage : 0,
      })),
    };
  }

  /**
   * Update monitoring thresholds
   */
  updateThresholds(newThresholds: Partial<typeof this.thresholds>): void {
    this.thresholds = { ...this.thresholds, ...newThresholds };
    this.emit("thresholds:updated", this.thresholds);
  }

  private async collectSystemMetrics(): Promise<void> {
    try {
      const metrics = await this.getCurrentSystemMetrics();

      // Update cache
      this.lastMetrics = metrics;
      this.lastMetricsAt = Date.now();

      // Store in history
      this.metricsHistory.push(metrics);

      // Limit history size
      if (this.metricsHistory.length > this.maxHistorySize) {
        this.metricsHistory.shift();
      }

      // Check for performance alerts
      const alerts = await this.getPerformanceAlerts();
      if (alerts.length > 0) {
        this.emit("alerts:generated", alerts);

        // Log critical alerts
        alerts.forEach((alert) => {
          if (alert.severity === "critical") {
            logger.error("[System] Critical alert", { message: alert.message });
          } else if (alert.severity === "high") {
            logger.warn("[System] High alert", { message: alert.message });
          }
        });
      }

      this.emit("metrics:collected", metrics);
    } catch (error) {
      logger.error("[System] Metrics collection error", { error });
      this.emit("metrics:error", error);
    }
  }

  private processNetworkStats(networkStats: any[]): SystemMetrics["network"] {
    return networkStats.map((iface: any) => {
      const lastStats = this.lastNetworkStats[iface.iface];
      let rx_sec = 0;
      let tx_sec = 0;

      if (lastStats) {
        const timeDiff = (iface.rx_sec - lastStats.time) / 1000; // Convert to seconds
        if (timeDiff > 0) {
          rx_sec = (iface.rx_bytes - lastStats.rx_bytes) / timeDiff;
          tx_sec = (iface.tx_bytes - lastStats.tx_bytes) / timeDiff;
        }
      }

      this.lastNetworkStats[iface.iface] = {
        ...iface,
        time: Date.now(),
      };

      return {
        interface: iface.iface,
        rx_bytes: iface.rx_bytes,
        tx_bytes: iface.tx_bytes,
        rx_sec,
        tx_sec,
      };
    });
  }

  private processTemperatureData(temp: any): SystemMetrics["temperature"] {
    const cpuTemps = Array.isArray(temp.cores) ? temp.cores : [temp.main || 0];

    return {
      main: temp.main || 0,
      max: temp.max || 0,
      cpu: cpuTemps,
      gpu: temp.gpu,
    };
  }

  private initializeNetworkMonitoring(): void {
    // Initialize network stats collection
    this.networkInterval = setInterval(async () => {
      try {
        const networkStats = await si.networkStats();
        this.processNetworkStats(networkStats);
      } catch (error) {
        logger.error("[System] Network stats error", { error });
      }
    }, this.networkCheckInterval);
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
export const systemMonitor = new SystemMonitor();
