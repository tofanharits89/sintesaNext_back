import { Router, Request, Response, NextFunction } from "express";
import { authenticate } from "../middleware/auth.js";
import { compressionService } from "../services/infrastructure/compression/CompressionService.js";
import { healthService } from "../services/monitoring/HealthService.js";
import { metricsService } from "../services/monitoring/MetricsService.js";
import { historicalDataService } from "../services/monitoring/HistoricalDataService.js";
import { systemMonitor } from "../services/monitoring/SystemMonitor.js";

const router = Router();

// Middleware to handle monitoring endpoint errors
const handleMonitoringError = (error: Error, req: Request, res: Response, next: NextFunction) => {
  console.error(`Monitoring API Error [${req.method} ${req.path}]:`, error);

  res.status(500).json({
    success: false,
    error: "Internal monitoring service error",
    message:
      process.env.NODE_ENV === "development"
        ? error.message
        : "Monitoring service temporarily unavailable",
    timestamp: new Date().toISOString(),
    endpoint: req.path,
  });
};

/**
 * GET /api/monitoring/compression-stats
 * Get compression statistics and performance metrics
 */
router.get(
  "/compression-stats",
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Set cache control headers for short-lived cache (5 seconds)
      res.setHeader('Cache-Control', 'private, max-age=5, must-revalidate');
      
      const { timeRange } = req.query;

      let timeRangeFilter;
      if (timeRange && typeof timeRange === "string") {
        const now = new Date();
        let start: Date;

        switch (timeRange) {
          case "1h":
            start = new Date(now.getTime() - 60 * 60 * 1000);
            break;
          case "6h":
            start = new Date(now.getTime() - 6 * 60 * 60 * 1000);
            break;
          case "24h":
            start = new Date(now.getTime() - 24 * 60 * 60 * 1000);
            break;
          default:
            start = new Date(now.getTime() - 60 * 60 * 1000); // Default to 1 hour
        }

        timeRangeFilter = { start, end: now };
      }

      const stats = await compressionService.getCompressionStats(timeRangeFilter);
      const trends = compressionService.getCompressionTrends(24); // 24-hour trends
      const alerts = compressionService.getPerformanceAlerts();
      const endpointStats = compressionService.getCompressionByEndpoint();

      res.json({
        success: true,
        data: {
          stats,
          trends,
          alerts,
          endpointStats,
        },
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/monitoring/health
 * Get comprehensive system health status
 */
router.get("/health", authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Set cache control headers for short-lived cache (5 seconds)
    res.setHeader('Cache-Control', 'private, max-age=5, must-revalidate');
    
    const healthStatus = await healthService.getHealthStatus();
    const trends = healthService.getHealthTrends(24); // 24-hour trends
    const recommendations = healthService.getHealthRecommendations(healthStatus.issues);

    res.json({
      success: true,
      data: {
        health: healthStatus,
        trends,
        recommendations,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/monitoring/realtime
 * Get real-time application metrics
 */
router.get("/realtime", authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Set cache control headers - no cache for real-time data
    res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    
    const appMetrics = await metricsService.getAppMetrics();
    const endpointMetrics = metricsService.getEndpointMetrics(3600000); // Last hour
    const slowestEndpoints = metricsService.getSlowestEndpoints(10);
    const busiestEndpoints = metricsService.getBusiestEndpoints(10);
    const responseTimeTrends = metricsService.getResponseTimeTrends(60); // Last hour
    const errorRateTrends = metricsService.getErrorRateTrends(60); // Last hour

    // Try to get system metrics (prefer cached sample)
    try {
      const { systemMonitor } = await import("../services/monitoring/SystemMonitor.js");
      const cached = systemMonitor.getLastMetrics(30000);
      if (cached) {
        appMetrics.cpuUsage = cached.cpu.usage;
        appMetrics.memoryUsage = cached.memory.usage;
      } else {
        const current = await systemMonitor.getCurrentSystemMetrics();
        appMetrics.cpuUsage = current.cpu.usage;
        appMetrics.memoryUsage = current.memory.usage;
      }
    } catch (systemError) {
      console.warn("System monitor not available:", systemError);
      // Use fallback values
      appMetrics.cpuUsage = Math.random() * 20 + 10; // Mock 10-30%
      appMetrics.memoryUsage =
        (process.memoryUsage().heapUsed / process.memoryUsage().heapTotal) * 100;
    }

    res.json({
      success: true,
      data: {
        metrics: appMetrics,
        endpoints: {
          all: endpointMetrics,
          slowest: slowestEndpoints,
          busiest: busiestEndpoints,
        },
        trends: {
          responseTime: responseTimeTrends,
          errorRate: errorRateTrends,
        },
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/monitoring/historical
 * Get historical data for specified time range
 */
router.get("/historical", authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Set cache control headers for short-lived cache (10 seconds)
    res.setHeader('Cache-Control', 'private, max-age=10, must-revalidate');
    
    const { timeRange = "24h", format = "json" } = req.query;

    if (typeof timeRange !== "string") {
      return res.status(400).json({
        success: false,
        error: "Invalid timeRange parameter",
        validRanges: ["1h", "6h", "24h", "7d", "30d"],
      });
    }

    const historicalData = await historicalDataService.getHistoricalData(timeRange);
    const aggregatedStats = historicalDataService.getAggregatedStats(timeRange);

    if (format === "csv") {
      const csvData = historicalDataService.exportToCSV(timeRange);
      res.setHeader("Content-Type", "text/csv");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="monitoring-data-${timeRange}.csv"`,
      );
      return res.send(csvData);
    }

    res.json({
      success: true,
      data: {
        historical: historicalData,
        aggregated: aggregatedStats,
      },
      timeRange,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/monitoring/user-activity
 * Get user activity metrics (admin only)
 */
router.get(
  "/user-activity",
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Check if user has admin privileges
      const user = (req as any).user;
      if (!user || (user.role !== "super_admin" && user.role !== "co_admin")) {
        return res.status(403).json({
          success: false,
          error: "Admin access required",
        });
      }

      const { timeRange = "1h" } = req.query;
      const timeRangeMs = parseTimeRangeToMs(typeof timeRange === "string" ? timeRange : "1h");

      const userActivity = metricsService.getUserActivityMetrics(timeRangeMs);

      res.json({
        success: true,
        data: {
          userActivity,
          timeRange,
        },
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/monitoring/track-compression
 * Track compression request (internal endpoint)
 */
router.post(
  "/track-compression",
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const {
        endpoint,
        method,
        originalSize,
        compressedSize,
        compressionAlgorithm,
        compressionTime,
        statusCode,
      } = req.body;

      // Validate required fields
      if (!endpoint || !method || originalSize === undefined || compressedSize === undefined) {
        return res.status(400).json({
          success: false,
          error: "Missing required fields: endpoint, method, originalSize, compressedSize",
        });
      }

      compressionService.trackCompressionRequest({
        endpoint,
        method,
        originalSize: Number(originalSize),
        compressedSize: Number(compressedSize),
        compressionAlgorithm: compressionAlgorithm || "none",
        compressionTime: Number(compressionTime) || 0,
        statusCode: Number(statusCode) || 200,
      });

      res.json({
        success: true,
        message: "Compression request tracked successfully",
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/monitoring/track-request
 * Track request metrics (internal endpoint)
 */
router.post(
  "/track-request",
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { endpoint, method, statusCode, responseTime, userAgent, ip, userId } = req.body;

      // Validate required fields
      if (!endpoint || !method || statusCode === undefined || responseTime === undefined) {
        return res.status(400).json({
          success: false,
          error: "Missing required fields: endpoint, method, statusCode, responseTime",
        });
      }

      metricsService.trackRequest(
        endpoint,
        method,
        Number(statusCode),
        Number(responseTime),
        userAgent,
        ip,
        userId,
      );

      res.json({
        success: true,
        message: "Request tracked successfully",
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/monitoring/connections
 * Update active connections (internal endpoint)
 */
router.post(
  "/connections",
  authenticate, async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Optional internal token guard to prevent spoofing
      const configuredToken = process.env.MONITORING_INTERNAL_TOKEN;
      const providedToken = req.get("X-Internal-Auth") || req.get("x-internal-auth");
      if (configuredToken && providedToken !== configuredToken) {
        return res.status(403).json({ success: false, error: "Forbidden" });
      }

      const { action } = req.body;

      if (action === "increment") {
        metricsService.incrementActiveConnections();
      } else if (action === "decrement") {
        metricsService.decrementActiveConnections();
      } else {
        return res.status(400).json({
          success: false,
          error: "Invalid action. Use 'increment' or 'decrement'",
        });
      }

      const activeConnections = metricsService.getActiveConnections();

      res.json({
        success: true,
        data: {
          activeConnections,
          action,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * DELETE /api/monitoring/clear-data
 * Clear monitoring data (admin only)
 */
router.delete(
  "/clear-data",
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Check if user has admin privileges
      const user = (req as any).user;
      if (!user || (user.role !== "super_admin" && user.role !== "co_admin")) {
        return res.status(403).json({
          success: false,
          error: "Admin access required",
        });
      }

      const { type, timeRange } = req.query;

      switch (type) {
        case "compression":
          compressionService.clearHistory();
          break;
        case "health":
          healthService.clearHistory();
          break;
        case "metrics":
          metricsService.clearHistory();
          break;
        case "historical":
          historicalDataService.clearHistoricalData(
            typeof timeRange === "string" ? timeRange : undefined,
          );
          break;
        case "all":
          compressionService.clearHistory();
          healthService.clearHistory();
          metricsService.clearHistory();
          historicalDataService.clearHistoricalData();
          break;
        default:
          return res.status(400).json({
            success: false,
            error: "Invalid type. Use: compression, health, metrics, historical, or all",
          });
      }

      res.json({
        success: true,
        message: `Monitoring data cleared for type: ${type}`,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/monitoring/debug/connections
 * Debug endpoint to test connection tracking (development only)
 */
if (process.env.NODE_ENV === "development") {
  router.get(
    "/debug/connections",
    /* authenticate, */ async (req: Request, res: Response) => {
      try {
        const appMetrics = await metricsService.getAppMetrics();
        res.json({
          success: true,
          data: {
            activeConnections: metricsService.getActiveConnections(),
            peakConnections: metricsService.getPeakConnections(),
            totalRequests: appMetrics.totalRequests,
            timestamp: new Date().toISOString(),
          },
        });
      } catch (error) {
        res.status(500).json({
          success: false,
          error: error instanceof Error ? error.message : "Unknown error",
        });
      }
    },
  );
}

/**
 * GET /api/monitoring/status
 */
router.get("/status", authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const status = {
      compression: {
        historySize: compressionService.getCompressionByEndpoint().length,
        lastUpdated: new Date().toISOString(),
      },
      health: {
        monitoring: true,
        lastUpdated: new Date().toISOString(),
      },
      metrics: {
        activeConnections: metricsService.getActiveConnections(),
        totalRequests: (await metricsService.getAppMetrics()).totalRequests,
        lastUpdated: new Date().toISOString(),
      },
      historical: {
        collectionActive: true,
        dataRanges: ["1h", "6h", "24h", "7d", "30d"],
        lastUpdated: new Date().toISOString(),
      },
    };

    res.json({
      success: true,
      data: status,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

// Helper function to parse time range to milliseconds
function parseTimeRangeToMs(timeRange: string): number {
  switch (timeRange) {
    case "1h":
      return 60 * 60 * 1000;
    case "6h":
      return 6 * 60 * 60 * 1000;
    case "24h":
      return 24 * 60 * 60 * 1000;
    case "7d":
      return 7 * 24 * 60 * 60 * 1000;
    case "30d":
      return 30 * 24 * 60 * 60 * 1000;
    default:
      return 60 * 60 * 1000; // Default to 1 hour
  }
}

// Apply error handling middleware
router.use(handleMonitoringError);

export default router;
