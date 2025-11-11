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

/**
 * Initialize monitoring system
 * Call this during application startup
 */
export async function initializeMonitoring(app: Express): Promise<void> {
  try {
    const config = monitoringConfig;

    console.log("🚀 Initializing Monitoring System...");
    console.log(`📊 Environment: ${process.env.NODE_ENV || "development"}`);
    console.log(`🔄 Collection Interval: ${config.collectionInterval}ms`);
    console.log(`💾 Storage: ${config.storage}`);
    console.log(
      `⚡ Features:`,
      Object.entries(config.features)
        .filter(([_, enabled]) => enabled)
        .map(([feature]) => feature)
        .join(", "),
    );

    // Initialize metrics collection middleware
    if (config.features.realTimeMetrics) {
      initializeMetricsCollection();
      console.log("✅ Real-time metrics collection enabled");
    }

    // Start system monitoring
    if (config.features.systemMonitoring) {
      await systemMonitor.startMonitoring(config.collectionInterval);
      console.log("✅ System monitoring started");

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
      console.log("✅ Historical data collection enabled");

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
        console.log("✅ Monitoring middleware applied");
      } else {
        console.log("ℹ️ Monitoring middleware already mounted - skipping");
      }
    }

    // Graceful shutdown handlers
    setupGracefulShutdown();

    console.log("🎉 Monitoring system initialized successfully!");

    // Log monitoring endpoints
    console.log("📈 Available monitoring endpoints:");
    console.log("   GET  /api/monitoring/compression-stats");
    console.log("   GET  /api/monitoring/health");
    console.log("   GET  /api/monitoring/realtime");
    console.log("   GET  /api/monitoring/historical");
    console.log("   GET  /api/monitoring/status");
    console.log("   POST /api/monitoring/track-compression");
    console.log("   POST /api/monitoring/track-request");
    console.log("   POST /api/monitoring/connections");
    console.log("   DELETE /api/monitoring/clear-data");
  } catch (error) {
    console.error("❌ Failed to initialize monitoring system:", error);
    throw error;
  }
}

/**
 * Setup event listeners for monitoring services
 */
function setupEventListeners(): void {
  compressionService.on("compression:cleaned", (count) => {
    console.log(`🧹 Compression history cleaned: ${count} entries removed`);
  });

  // Health service events
  healthService.on("health:updated", (status) => {
    if (status.status !== "healthy") {
      console.warn(
        `🏥 Health status: ${status.status.toUpperCase()} - ${status.issues.length} issues`,
      );
    }
  });

  healthService.on("health:error", (error) => {
    console.error("❌ Health monitoring error:", error);
  });

  // Metrics service events
  metricsService.on("request:tracked", (request) => {
    if (process.env.NODE_ENV === "development" && request.responseTime > 1000) {
      console.warn(
        `🐌 Slow request: ${request.method} ${request.endpoint} - ${request.responseTime}ms`,
      );
    }
  });

  metricsService.on("connections:updated", (count) => {
    if (process.env.NODE_ENV === "development" && count > 50) {
      console.warn(`🔗 High connection count: ${count}`);
    }
  });

  // Historical data service events
  historicalDataService.on("metrics:collected", (snapshot) => {
    if (process.env.NODE_ENV === "development") {
      console.log(
        `📊 Metrics collected: CPU ${snapshot.cpuUsage.toFixed(1)}%, Memory ${snapshot.memoryUsage.toFixed(1)}%`,
      );
    }
  });

  historicalDataService.on("metrics:error", (error) => {
    console.error("❌ Historical data collection error:", error);
  });

  // System monitor events
  systemMonitor.on("alerts:generated", (alerts) => {
    const criticalAlerts = alerts.filter((alert: any) => alert.severity === "critical");
    const highAlerts = alerts.filter((alert: any) => alert.severity === "high");

    if (criticalAlerts.length > 0) {
      console.error(`🚨 CRITICAL ALERTS (${criticalAlerts.length}):`);
      criticalAlerts.forEach((alert: any) => {
        console.error(`   ${alert.message}`);
      });
    }

    if (highAlerts.length > 0) {
      console.warn(`⚠️  HIGH ALERTS (${highAlerts.length}):`);
      highAlerts.forEach((alert: any) => {
        console.warn(`   ${alert.message}`);
      });
    }
  });

  systemMonitor.on("monitoring:error", (error) => {
    console.error("❌ System monitoring error:", error);
  });

  console.log("✅ Monitoring event listeners configured");
}

/**
 * Setup graceful shutdown handlers
 */
function setupGracefulShutdown(): void {
  const shutdown = async (signal: string) => {
    console.log(`\n🛑 Received ${signal}. Shutting down monitoring system gracefully...`);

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

      console.log("✅ Monitoring system shutdown complete");
    } catch (error) {
      console.error("❌ Error during monitoring shutdown:", error);
    }
  };

  // Register shutdown handlers
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGUSR2", () => shutdown("SIGUSR2")); // For nodemon restarts

  // Handle uncaught exceptions
  process.on("uncaughtException", (error) => {
    console.error("💥 Uncaught Exception:", error);
    shutdown("uncaughtException");
    process.exit(1);
  });

  // Handle unhandled promise rejections
  process.on("unhandledRejection", (reason, promise) => {
    console.error("💥 Unhandled Rejection at:", promise, "reason:", reason);
    shutdown("unhandledRejection");
    process.exit(1);
  });

  console.log("✅ Graceful shutdown handlers configured");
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
    console.error("Monitoring health check failed:", error);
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
