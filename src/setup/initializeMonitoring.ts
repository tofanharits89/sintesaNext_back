import { Express } from "express";
import { compressionService } from "../services/infrastructure/compression/CompressionService.js";
import { healthService } from "../services/monitoring/HealthService.js";
import { metricsService } from "../services/monitoring/MetricsService.js";
import { historicalDataService } from "../services/monitoring/HistoricalDataService.js";
import { systemMonitor } from "../services/monitoring/SystemMonitor.js";
import {
  initializeMetricsCollection,
  cleanupMetricsCollection,
} from "../middleware/metricsCollector.js";
import { monitoringConfig } from "../config/monitoring.js";
import logger from "../config/logger.js";

/**
 * Initialize monitoring system
 * Call this during application startup
 */
export async function initializeMonitoring(app: Express): Promise<void> {
  try {
    const config = monitoringConfig;

    const enabledFeatures = Object.keys(config.features).filter((k) => (config.features as any)[k]).join(", ");
    logger.info(`[Monitoring] Initializing (interval: ${config.collectionInterval}ms, features: ${enabledFeatures})`);

    // Initialize metrics collection middleware
    if (config.features.realTimeMetrics) {
      initializeMetricsCollection();
    }

    // Start system monitoring
    if (config.features.systemMonitoring) {
      await systemMonitor.startMonitoring(config.collectionInterval);

      // Update thresholds from config
      systemMonitor.updateThresholds({
        cpu: config.thresholds.cpu,
        memory: config.thresholds.memory,
        disk: config.thresholds.disk,
        temperature: config.thresholds.temperature,
      });
    }

    // Start historical data collection
    if (config.features.historicalData) {

      // Collect initial data point
      await historicalDataService.collectMetrics();
    }

    // Setup event listeners for monitoring services
    setupEventListeners();

    // Apply monitoring middleware to Express app (guard double-mount)
    if (config.features.realTimeMetrics) {
      const alreadyMounted = (app as any).locals?.__metricsCollectionMounted;
      if (!alreadyMounted) {
        const { applyMetricsCollection } = await import("../middleware/metricsCollector.js");
        app.use(applyMetricsCollection);
        (app as any).locals = (app as any).locals || {};
        (app as any).locals.__metricsCollectionMounted = true;
      }
    }

    // Graceful shutdown handlers
    setupGracefulShutdown();

    logger.info("[Monitoring] System initialized successfully");
  } catch (error) {
    logger.error("[Monitoring] Failed to initialize", { error });
    throw error;
  }
}

/**
 * Setup event listeners for monitoring services
 */
function setupEventListeners(): void {
  compressionService.on("compression:cleaned", (count) => {
    logger.debug("[Monitoring] Compression history cleaned", { entriesRemoved: count });
  });

  // Health service events
  healthService.on("health:updated", (status) => {
    if (status.status !== "healthy") {
      logger.warn("[Monitoring] Health status changed", {
        status: status.status,
        issues: status.issues.length,
      });
    }
  });

  healthService.on("health:error", (error) => {
    logger.error("[Monitoring] Health check error", { error });
  });

  // Metrics service events
  metricsService.on("request:tracked", (request) => {
    if (process.env.NODE_ENV === "development" && request.responseTime > 1000) {
      logger.warn("[Monitoring] Slow request", {
        method: request.method,
        endpoint: request.endpoint,
        responseTime: `${request.responseTime}ms`,
      });
    }
  });

  metricsService.on("connections:updated", (count) => {
    if (process.env.NODE_ENV === "development" && count > 50) {
      logger.warn("[Monitoring] High connection count", { count });
    }
  });

  // Historical data service events - only log in debug mode to reduce noise
  historicalDataService.on("metrics:collected", (snapshot) => {
    logger.debug("[Monitoring] Metrics collected", {
      cpu: `${snapshot.cpuUsage.toFixed(1)}%`,
      memory: `${snapshot.memoryUsage.toFixed(1)}%`,
    });
  });

  historicalDataService.on("metrics:error", (error) => {
    logger.error("[Monitoring] Historical data collection error", { error });
  });

  // System monitor events
  systemMonitor.on("alerts:generated", (alerts) => {
    const criticalAlerts = alerts.filter((alert: any) => alert.severity === "critical");
    const highAlerts = alerts.filter((alert: any) => alert.severity === "high");

    if (criticalAlerts.length > 0) {
      logger.error("[Monitoring] Critical alerts", {
        count: criticalAlerts.length,
        messages: criticalAlerts.map((a: any) => a.message),
      });
    }

    if (highAlerts.length > 0) {
      logger.warn("[Monitoring] High priority alerts", {
        count: highAlerts.length,
        messages: highAlerts.map((a: any) => a.message),
      });
    }
  });

  systemMonitor.on("monitoring:error", (error) => {
    logger.error("[Monitoring] System monitoring error", { error });
  });

}

/**
 * Setup graceful shutdown handlers
 */
function setupGracefulShutdown(): void {
  const shutdown = async (signal: string) => {
    logger.info("[Monitoring] Shutdown initiated", { signal });

    try {
      // Stop monitoring services
      systemMonitor.stopMonitoring();
      historicalDataService.stopDataCollection();
      healthService.stopMonitoring();

      // Cleanup metrics collection
      cleanupMetricsCollection();

      // Destroy service instances
      compressionService.destroy();
      healthService.destroy();
      metricsService.destroy();
      historicalDataService.destroy();
      systemMonitor.destroy();

      logger.info("[Monitoring] Shutdown complete");
    } catch (error) {
      logger.error("[Monitoring] Shutdown error", { error });
    }
  };

  // Register shutdown handlers
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGUSR2", () => shutdown("SIGUSR2")); // For nodemon restarts

  // Handle uncaught exceptions
  process.on("uncaughtException", (error) => {
    logger.error("[Monitoring] Uncaught exception", { error: error.message, stack: error.stack });
    shutdown("uncaughtException");
    process.exit(1);
  });

  // Handle unhandled promise rejections
  process.on("unhandledRejection", (reason, promise) => {
    logger.error("[Monitoring] Unhandled rejection", { reason });
    shutdown("unhandledRejection");
    process.exit(1);
  });
}

/**
 * Get monitoring system status
 */
export function getMonitoringStatus(): {
  initialized: boolean;
  services: {
    compression: boolean;
    health: boolean;
    metrics: boolean;
    historical: boolean;
    system: boolean;
  };
  config: typeof monitoringConfig;
  uptime: number;
} {
  return {
    initialized: true,
    services: {
      compression: !!compressionService,
      health: !!healthService,
      metrics: !!metricsService,
      historical: !!historicalDataService,
      system: !!systemMonitor,
    },
    config: monitoringConfig,
    uptime: process.uptime(),
  };
}

/**
 * Health check for monitoring system
 */
export async function monitoringHealthCheck(): Promise<{
  status: "healthy" | "warning" | "critical";
  services: Record<string, boolean>;
  lastUpdate: Date;
  uptime: number;
}> {
  const now = new Date();
  const uptime = process.uptime();

  try {
    // Check each service
    const services = {
      compression: await checkCompressionService(),
      health: await checkHealthService(),
      metrics: await checkMetricsService(),
      historical: await checkHistoricalService(),
      system: await checkSystemMonitor(),
    };

    const healthyServices = Object.values(services).filter(Boolean).length;
    const totalServices = Object.keys(services).length;

    let status: "healthy" | "warning" | "critical";
    if (healthyServices === totalServices) {
      status = "healthy";
    } else if (healthyServices >= totalServices * 0.7) {
      status = "warning";
    } else {
      status = "critical";
    }

    return {
      status,
      services,
      lastUpdate: now,
      uptime,
    };
  } catch (error) {
    logger.error("[Monitoring] Health check failed", { error });
    return {
      status: "critical",
      services: {},
      lastUpdate: now,
      uptime,
    };
  }
}

// Individual service health checks
async function checkCompressionService(): Promise<boolean> {
  try {
    await compressionService.getCompressionStats();
    return true;
  } catch {
    return false;
  }
}

async function checkHealthService(): Promise<boolean> {
  try {
    await healthService.getHealthStatus();
    return true;
  } catch {
    return false;
  }
}

async function checkMetricsService(): Promise<boolean> {
  try {
    await metricsService.getAppMetrics();
    return true;
  } catch {
    return false;
  }
}

async function checkHistoricalService(): Promise<boolean> {
  try {
    await historicalDataService.getHistoricalData("1h");
    return true;
  } catch {
    return false;
  }
}

async function checkSystemMonitor(): Promise<boolean> {
  try {
    await systemMonitor.getCurrentSystemMetrics();
    return true;
  } catch {
    return false;
  }
}

/**
 * Export monitoring utilities
 */
export { compressionService, healthService, metricsService, historicalDataService, systemMonitor };
