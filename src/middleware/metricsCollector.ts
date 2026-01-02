import { Request, Response, NextFunction } from "express";
import { metricsService } from "../services/monitoring/MetricsService.js";
import { compressionService } from "../services/infrastructure/compression/CompressionService.js";

// Request augmentation moved to src/types/express/index.d.ts

/**
 * Metrics Collection Middleware
 * Tracks request metrics and compression data for monitoring
 */
export const metricsCollector = (req: Request, res: Response, next: NextFunction) => {
  // Prevent double application if middleware is mounted twice
  if ((req as any)._metricsCollectorApplied) {
    return next();
  }
  (req as any)._metricsCollectorApplied = true;

  // Record start time
  req.startTime = Date.now();

  // Track connection start
  metricsService.incrementActiveConnections();

  // Store original response methods
  const originalWrite = res.write;
  const originalEnd = res.end;
  const originalJson = res.json;

  let responseSize = 0;
  let isCompressed = false;

  // Override res.write to track response size
  res.write = function (this: Response, chunk: any, encoding?: any) {
    if (chunk) {
      responseSize += Buffer.byteLength(chunk, encoding);
    }
    return originalWrite.call(this, chunk, encoding);
  } as any;

  // Override res.json to record uncompressed original length (do not mutate responseSize)
  res.json = function (this: Response, obj: any) {
    try {
      const jsonString = JSON.stringify(obj);
      const originalLen = Buffer.byteLength(jsonString, "utf8");
      // record original (uncompressed) length for compression metrics (kept server-side)
      (res as any).locals = res.locals || {};
      (res as any).locals.__originalContentLength = originalLen;
    } catch { }
    return originalJson.call(this, obj);
  } as any;

  // Override res.end to finalize metrics collection
  res.end = function (this: Response, chunk: any, encoding?: any) {
    if (chunk) {
      responseSize += Buffer.byteLength(chunk, encoding);
    }

    // Calculate response time
    const responseTime = req.startTime ? Date.now() - req.startTime : 0;

    // Get compression information
    const contentEncoding = res.getHeader("content-encoding") as string;
    const compressionAlgorithm: "gzip" | "brotli" | "none" =
      contentEncoding === "gzip" ? "gzip" : contentEncoding === "br" ? "brotli" : "none";

    // Determine sizes: original (uncompressed) and compressed
    const originalSize = (res as any).locals?.__originalContentLength;

    const headerCompressed = res.getHeader("content-length");
    const compressedSize = headerCompressed ? Number(headerCompressed) : responseSize;

    // Track request metrics
    metricsService.trackRequest(
      req.route?.path || req.path,
      req.method,
      res.statusCode,
      responseTime,
      req.get("User-Agent"),
      req.ip,
      (req as any).user?.id,
    );

    // Track compression metrics if applicable
    if (compressionAlgorithm !== "none" && compressedSize > 0) {
      const safeOriginalSize = typeof originalSize === "number" && originalSize > 0 ? originalSize : compressedSize;
      compressionService.trackCompressionRequest({
        endpoint: req.route?.path || req.path,
        method: req.method,
        originalSize: safeOriginalSize,
        compressedSize,
        compressionAlgorithm,
        compressionTime: 0, // We can't easily measure this at middleware level
        statusCode: res.statusCode,
      });
    }

    // Track connection end
    metricsService.decrementActiveConnections();

    // Call original end method
    return originalEnd.call(this, chunk, encoding);
  } as any;

  // Handle response errors
  res.on("error", (error) => {
    console.error("Response error in metrics collector:", error);
    metricsService.decrementActiveConnections();
  });

  // Handle request errors
  req.on("error", (error) => {
    console.error("Request error in metrics collector:", error);
    metricsService.decrementActiveConnections();
  });

  next();
};

/**
 * Performance Monitoring Middleware
 * Logs slow requests and performance issues
 */
export const performanceMonitor = (threshold: number = 1000) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const startTime = Date.now();

    res.on("finish", () => {
      const responseTime = Date.now() - startTime;

      if (responseTime > threshold) {
        console.warn(
          `🐌 Slow Request Alert: ${req.method} ${req.path} took ${responseTime}ms (${res.statusCode})`,
        );

        // Log additional context for performance debugging
        console.warn("Performance context:", {
          method: req.method,
          path: req.path,
          statusCode: res.statusCode,
          responseTime,
          userAgent: req.get("User-Agent"),
          ip: req.ip,
          contentLength: res.getHeader("content-length"),
          userId: (req as any).user?.id,
        });
      }
    });

    next();
  };
};

/**
 * Error Metrics Middleware
 * Tracks error rates and types for monitoring
 */
export const errorMetricsCollector = (req: Request, res: Response, next: NextFunction) => {
  const originalJson = res.json;

  res.json = function (this: Response, obj: any) {
    // Track error responses
    if (res.statusCode >= 400) {
      const errorType = res.statusCode >= 500 ? "server_error" : "client_error";

      console.warn(
        `🚨 Error Response: ${req.method} ${req.path} - ${res.statusCode} (${errorType})`,
        {
          method: req.method,
          path: req.path,
          statusCode: res.statusCode,
          errorType,
          userId: (req as any).user?.id,
          userAgent: req.get("User-Agent"),
          ip: req.ip,
        },
      );
    }

    return originalJson.call(this, obj);
  } as any;

  next();
};

/**
 * Memory Usage Monitor
 * Tracks memory usage periodically
 */
export class MemoryUsageMonitor {
  private interval: NodeJS.Timeout | null = null;
  private threshold: number;

  constructor(threshold: number = 90) {
    this.threshold = threshold;
  }

  start(intervalMs: number = 30000) {
    this.interval = setInterval(() => {
      const memUsage = process.memoryUsage();
      const heapUsedPercent = (memUsage.heapUsed / memUsage.heapTotal) * 100;

      if (heapUsedPercent > this.threshold) {
        console.warn(`🧠 High Memory Usage Alert: ${heapUsedPercent.toFixed(2)}%`, {
          heapUsed: Math.round(memUsage.heapUsed / 1024 / 1024) + " MB",
          heapTotal: Math.round(memUsage.heapTotal / 1024 / 1024) + " MB",
          external: Math.round(memUsage.external / 1024 / 1024) + " MB",
          rss: Math.round(memUsage.rss / 1024 / 1024) + " MB",
        });
      }
    }, intervalMs);
  }

  stop() {
    if (this.interval) {
      clearInterval(this.interval);
    }
  }
}

/**
 * Create a memory monitor instance
 */
export const memoryMonitor = new MemoryUsageMonitor();

/**
 * Combined Metrics Middleware
 * Applies all metrics collection
 */
export const applyMetricsCollection = [
  metricsCollector,
  errorMetricsCollector,
  performanceMonitor(1000), // Alert on requests > 1s
];

/**
 * Initialize metrics collection
 * Call this during application startup
 */
export function initializeMetricsCollection() {
  // Start memory monitoring
  memoryMonitor.start(30000); // Check every 30 seconds

  console.log("📊 Metrics collection initialized");
  console.log("📈 Monitoring: Request tracking, compression metrics, performance alerts");
  console.log("🧠 Memory monitoring: Active (threshold: 90%)");
}

/**
 * Cleanup metrics collection
 * Call this during application shutdown
 */
export function cleanupMetricsCollection() {
  memoryMonitor.stop();
  console.log("📊 Metrics collection cleaned up");
}
