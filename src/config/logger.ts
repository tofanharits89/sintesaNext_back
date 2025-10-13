import winston from "winston";
import DailyRotateFile from "winston-daily-rotate-file";
import path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
import fs from "fs";
import { Request, Response, NextFunction } from "express";

const __filename = fileURLToPath(import.meta.url);
const __loggerDirname = dirname(__filename);

// Define log levels
const levels = {
  error: 0,
  warn: 1,
  info: 2,
  http: 3,
  debug: 4,
} as const;

// Define log colors
const colors = {
  error: "red",
  warn: "yellow",
  info: "green",
  http: "magenta",
  debug: "white",
} as const;

winston.addColors(colors as any);

// Define log format
const devConsoleFormat = winston.format.combine(
  winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss:ms" }),
  winston.format.colorize({ all: true }),
  winston.format.errors({ stack: true }),
  winston.format.printf((info) => {
    const { timestamp, level, message, ...meta } = info;
    let log = `${timestamp} ${level}: ${message}`;
    
    // Add metadata if present
    if (Object.keys(meta).length > 0) {
      // Remove winston internal fields
      const { service, environment, version, ...cleanMeta } = meta;
      if (Object.keys(cleanMeta).length > 0) {
        log += `\n${JSON.stringify(cleanMeta, null, 2)}`;
      }
    }
    
    return log;
  }),
);

// Redact sensitive fields in structured logs (applies to file transports)
const redact = winston.format((info) => {
  // keys are compared case-insensitively
  const sensitiveKeys = [
    'authorization',
    'cookie',
    'set-cookie',
    'accesstoken',
    'refreshtoken',
    'password',
    'email',
  ];

  const scrub = (obj: any): any => {
    if (!obj || typeof obj !== 'object') return obj;
    for (const k of Object.keys(obj)) {
      const lower = k.toLowerCase();
      if (sensitiveKeys.includes(lower)) {
        obj[k] = '[REDACTED]';
      } else if (obj[k] && typeof obj[k] === 'object') {
        obj[k] = scrub(obj[k]);
      }
    }
    return obj;
  };

  // winston.format.metadata stores extra fields under info.metadata
  if ((info as any).metadata) {
    (info as any).metadata = scrub({ ...(info as any).metadata });
  }
  return info;
});

// Define structured JSON format for files (better for parsing/monitoring)
const fileFormat = winston.format.combine(
  winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss:ms" }),
  winston.format.errors({ stack: true }), // Capture full stack traces
  winston.format.metadata({ fillExcept: ['message', 'level', 'timestamp', 'label'] }),
  redact(), // redact sensitive fields before serializing
  winston.format.json(), // Structured JSON format
);

// Ensure logs directory exists
const logsDir = path.join(__loggerDirname, "../../logs");
try {
  if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
  }
} catch {
  // ignore directory creation errors; console transport will still work
}

// Define which transports the logger must use
const transports: any[] = [];

// Console transport: colorized in non-production, JSON in production
if (process.env.NODE_ENV === "production") {
  transports.push(
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.errors({ stack: true }),
        winston.format.json(),
      ),
    }),
  );
} else {
  transports.push(
    new winston.transports.Console({
      format: devConsoleFormat,
    }),
  );
}

// Error log file transport with daily rotation
transports.push(
  new DailyRotateFile({
    filename: path.join(__loggerDirname, "../../logs/error-%DATE%.log"),
    datePattern: "YYYY-MM-DD",
    zippedArchive: true,
    maxSize: "20m",
    maxFiles: "14d",
    level: "error",
    format: fileFormat,
  }),
);

// Combined log file transport with daily rotation
transports.push(
  new DailyRotateFile({
    filename: path.join(__loggerDirname, "../../logs/combined-%DATE%.log"),
    datePattern: "YYYY-MM-DD",
    zippedArchive: true,
    maxSize: "20m",
    maxFiles: "14d",
    format: fileFormat,
  }),
);

// Create the logger with enhanced metadata
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || "info",
  levels: levels as any,
  defaultMeta: {
    service: "sintesa-backend",
    environment: process.env.NODE_ENV || "development",
    version: process.env.npm_package_version || "1.0.0",
  },
  transports,
});

// Create stream for Morgan HTTP logging
// Assign via any to avoid type friction with winston.Logger
(logger as any).stream = {
  write: (message: string) => (logger as any).http(message.trim()),
};

// ============================================================================
// ENHANCED ERROR HANDLING - Global error handlers for production safety
// ============================================================================

/**
 * Global handler for unhandled promise rejections
 * Logs the error but doesn't crash the process (for production stability)
 */
process.on("unhandledRejection", (reason: any, promise: Promise<any>) => {
  logger.error("Unhandled Promise Rejection - This should be handled!", {
    reason: reason?.message || reason,
    stack: reason?.stack,
    promise: promise.toString(),
    type: "unhandledRejection",
  });
  
  // In production, continue running. In development, you might want to crash
  if (process.env.NODE_ENV === "development") {
    console.error("⚠️  Unhandled Promise Rejection detected!");
  }
});

/**
 * Global handler for uncaught exceptions
 * These are critical - log and gracefully shut down
 */
process.on("uncaughtException", (error: Error) => {
  logger.error("Uncaught Exception - Critical error, shutting down!", {
    error: error.message,
    stack: error.stack,
    type: "uncaughtException",
  });
  
  // Give time to flush logs before exiting
  setTimeout(() => {
    process.exit(1);
  }, 1000);
});

/**
 * Graceful shutdown handler
 * Ensures logs are flushed on SIGTERM/SIGINT
 */
const gracefulShutdown = (signal: string) => {
  logger.info(`Received ${signal}, starting graceful shutdown...`, {
    signal,
    uptime: process.uptime(),
  });
  
  // Close logger transports
  logger.close();
  
  // Exit after brief delay to flush logs
  setTimeout(() => {
    process.exit(0);
  }, 500);
};

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

// ============================================================================
// REQUEST CORRELATION - Add unique request IDs for tracking
// ============================================================================

/**
 * Middleware to add correlation ID to each request
 * Usage: app.use(requestLogger);
 */
export const requestLogger = (req: Request, res: Response, next: NextFunction) => {
  // Generate unique request ID
  const requestId = req.headers['x-request-id'] as string || 
                    `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  
  // Attach to request for use in route handlers
  (req as any).id = requestId;
  (req as any).logger = logger.child({ 
    requestId,
    method: req.method,
    path: req.path,
    ip: req.ip,
  });
  
  // Add to response headers for client debugging
  res.setHeader('X-Request-ID', requestId);
  
  // Log request start
  (req as any).logger.debug('Request started', {
    userAgent: req.headers['user-agent'],
    query: Object.keys(req.query).length > 0 ? req.query : undefined,
  });
  
  // Track request duration
  const startTime = Date.now();
  
  // Log when response finishes
  res.on('finish', () => {
    const duration = Date.now() - startTime;
    const level = res.statusCode >= 400 ? 'warn' : 'info';
    
    (req as any).logger.log(level, 'Request completed', {
      statusCode: res.statusCode,
      duration: `${duration}ms`,
    });
  });
  
  next();
};

// ============================================================================
// ERROR LOGGING HELPER - Enhanced error logging with context
// ============================================================================

/**
 * Log errors with full context and metadata
 * Usage: logError(error, { userId: '123', action: 'login' });
 */
export function logError(error: Error | any, context?: Record<string, any>) {
  const errorInfo: Record<string, any> = {
    message: error?.message || String(error),
    stack: error?.stack,
    name: error?.name,
    code: error?.code,
    statusCode: error?.statusCode,
    ...context,
  };
  
  // Add more context if available
  if (error?.sql) errorInfo.sql = error.sql;
  if (error?.query) errorInfo.query = error.query;
  if (error?.params) errorInfo.params = error.params;
  
  logger.error(error?.message || 'Unknown error', errorInfo);
}

// ============================================================================
// SECURITY LOGGING - Track security-relevant events
// ============================================================================

/**
 * Log security events (authentication, authorization, suspicious activity)
 * Usage: logSecurityEvent('failed_login', { username: 'test', ip: '1.2.3.4' });
 */
export function logSecurityEvent(event: string, details: Record<string, any>) {
  logger.warn(`Security Event: ${event}`, {
    securityEvent: event,
    timestamp: new Date().toISOString(),
    ...details,
  });
}

// ============================================================================
// PERFORMANCE LOGGING - Track slow operations
// ============================================================================

/**
 * Log slow database queries or operations
 * Usage: logSlowOperation('database_query', 1500, { query: 'SELECT ...' });
 */
export function logSlowOperation(
  operation: string, 
  durationMs: number, 
  details?: Record<string, any>
) {
  const threshold = parseInt(process.env.SLOW_OPERATION_THRESHOLD_MS || '1000', 10);
  
  if (durationMs > threshold) {
    logger.warn(`Slow operation detected: ${operation}`, {
      operation,
      duration: `${durationMs}ms`,
      threshold: `${threshold}ms`,
      ...details,
    });
  }
}

export default logger;

