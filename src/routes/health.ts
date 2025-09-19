/**
 * Lightweight Health Check Endpoint
 *
 * Provides basic health status without authentication or database dependencies
 * Optimized for frontend monitoring (CheckBackend component)
 */

import express from "express";
import logger from "../config/logger.js";

const router = express.Router();

/**
 * Lightweight health check endpoint - no authentication required
 * GET /api/v1/health
 *
 * This endpoint is designed to be fast and reliable for frontend monitoring.
 * It doesn't check database connections or perform complex validations.
 */
router.get("/", async (req: any, res: any) => {
  try {
    const healthData: any = {
      status: "healthy",
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      version: process.env.API_VERSION || "1.0.0",
      environment: process.env.NODE_ENV || "development",
    };

    // Basic memory check to ensure server isn't overwhelmed
    const memoryUsage = process.memoryUsage();
    const memoryUsageMB = {
      rss: Math.round(memoryUsage.rss / 1024 / 1024),
      heapTotal: Math.round(memoryUsage.heapTotal / 1024 / 1024),
      heapUsed: Math.round(memoryUsage.heapUsed / 1024 / 1024),
      external: Math.round(memoryUsage.external / 1024 / 1024),
    };

    // Simple memory threshold check (warn if heap usage > 500MB)
    if (memoryUsageMB.heapUsed > 500) {
      healthData.status = "warning";
      (healthData as any).warning = "High memory usage detected";
    }

    healthData.memory = memoryUsageMB;

    (logger as any).debug("Health check completed", {
      status: healthData.status,
      uptime: healthData.uptime,
      memoryUsed: memoryUsageMB.heapUsed,
    });

    res.status(200).json({
      success: true,
      data: healthData,
    });
  } catch (error: any) {
    (logger as any).error("Lightweight health check failed:", error);

    res.status(503).json({
      success: false,
      error: "Service temporarily unavailable",
      data: {
        status: "unhealthy",
        timestamp: new Date().toISOString(),
        error: error.message,
      },
    });
  }
});

/**
 * Detailed health check with optional database connectivity
 * GET /api/v1/health/detailed
 *
 * This endpoint provides more comprehensive health information
 * but may take longer to respond due to database checks.
 */
router.get("/detailed", async (req: any, res: any) => {
  try {
    const healthData: any = {
      status: "healthy",
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      version: process.env.API_VERSION || "1.0.0",
      environment: process.env.NODE_ENV || "development",
      services: {
        api: "operational",
        database: "checking...",
      },
    };

    // Test database connection if available
    try {
      const sequelize = (await import("../config/sequelize.js")).default as any;
      await sequelize.authenticate();
      healthData.services.database = "operational";
      (logger as any).debug("Database health check passed");
    } catch (dbError: any) {
      (logger as any).warn("Database health check failed:", dbError.message);
      healthData.services.database = "degraded";
      healthData.status = "degraded";
      healthData.warnings = healthData.warnings || [];
      healthData.warnings.push("Database connectivity issues");
    }

    // Memory and performance metrics
    const memoryUsage = process.memoryUsage();
    healthData.metrics = {
      memory: {
        rss: Math.round(memoryUsage.rss / 1024 / 1024),
        heapTotal: Math.round(memoryUsage.heapTotal / 1024 / 1024),
        heapUsed: Math.round(memoryUsage.heapUsed / 1024 / 1024),
        external: Math.round(memoryUsage.external / 1024 / 1024),
      },
      uptime: process.uptime(),
      timestamp: Date.now(),
    };

    res.status(healthData.status === "healthy" ? 200 : 503).json({
      success: true,
      data: healthData,
    });
  } catch (error: any) {
    (logger as any).error("Detailed health check failed:", error);

    res.status(503).json({
      success: false,
      error: "Service unavailable",
      data: {
        status: "unhealthy",
        timestamp: new Date().toISOString(),
        error: error.message,
      },
    });
  }
});

export default router;

