/**
 * Lightweight Health Check Endpoint
 *
 * Provides basic health status without authentication or database dependencies
 * Optimized for frontend monitoring (CheckBackend component) and external uptime checks.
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

    // This is a high-frequency endpoint, so we use debug level logging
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

export default router;

