// Load environment variables FIRST before any other imports
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { loadEnv } from "./config/env.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Only use .env.local (dev) or .env.production (prod), or ENV_FILE if provided
loadEnv();

// Now import everything else after env is loaded
import { helmetWithCSP } from "./config/security.js";
import { createServer } from "http";
import { createServer as createNetServer } from "net";

// Import configurations
import logger from "./config/logger.js";
import { config } from "./config/index.js";
import { createApp } from "./app.js";
import sequelize, { testMainConnection, syncDatabase } from "./config/sequelize.js";
import { testConnectionMonev2025 } from "./config/sequelizeMonev.js";
import { testNadineConnection, syncNadineDatabase } from "./config/sequelize.js";

// Import utilities
import { initializeTestUsers } from "./utils/initDatabase.js";
// Session cleanup is handled automatically by Redis TTL - no cleanup needed
import { validateSidTTLAtStartup } from "./utils/ttlValidator.js";
import { sessionConfig } from "./config/sessionConfig.js";
import { CACHE_TTL_CONFIG } from "./config/cacheConfig.js";

// Import cache (single import to avoid multiple instances)
import { cache } from "./services/infrastructure/cache/cache.js";

// Import middleware
import { healthCache, staticCache } from "./middleware/cacheMiddleware.js";

// Import Socket.IO handlers
import { initializeSocket } from "./socket/index.js";

// Build Express app via app builder, injecting server-specific middleware and routes
const app = createApp(
  // prepend: trust proxy and server-specific early routes (health with cache)
  (app) => {
    // Configure trust proxy more securely
    // TRUST_PROXY=1 trusts only the first proxy (recommended for rate limiting)
    // TRUST_PROXY=true trusts all proxies (permissive, not secure for rate limiting)
    const trustProxyValue = process.env.TRUST_PROXY;
    if (trustProxyValue) {
      if (trustProxyValue === "true") {
        // In production, use subnet-based trust for better security
        app.set(
          "trust proxy",
          process.env.NODE_ENV === "production"
            ? "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,127.0.0.1"
            : true,
        );
      } else {
        // Use numeric value to trust specific number of proxies
        app.set("trust proxy", parseInt(trustProxyValue, 10) || 1);
      }
    }
    // Health check endpoint with caching (server-specific)
    app.get("/health", healthCache(), (req, res) => {
      res.status(200).json({
        status: "healthy",
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        environment: process.env.NODE_ENV || "development",
      });
    });
    // Test caching endpoint (server-specific)
    app.get("/test-caching", staticCache(), (req, res) => {
      const staticData = {
        message: "This is a static test endpoint to verify ETag caching functionality",
        data: {
          id: 1,
          name: "Static Test Item",
          description:
            "This endpoint always returns the same data to test ETag-based conditional requests",
          version: "1.0.0",
          created: "2025-01-08T10:00:00.000Z",
        },
        dbConnected: true,
        cachingTest: true,
      };
      res.status(200).json(staticData);
    });
  },
  // beforeSecurity: No session middleware needed - using database-only sessions
  (app) => {
    // Session validation is now handled by session middleware and database checks
  },
  // append: apply CSP
  (app) => {
    app.use(helmetWithCSP());
  },
);

const server = createServer(app);
server.requestTimeout = Number(process.env.SERVER_REQUEST_TIMEOUT_MS || 660000); // 11 minutes
server.headersTimeout = Number(process.env.SERVER_HEADERS_TIMEOUT_MS || 665000); // must be > requestTimeout

// Configuration (centralized)
const PORT: number = config.app.port;
const API_PREFIX = config.app.apiPrefix;
const NODE_ENV = config.app.env;

// Derive a concrete allowlist array for Socket.IO from centralized config
// Build allowed origins list with support for private network IPs
const baseOrigins = [
  ...config.cors.origins,
  ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : []),
  ...(process.env.FRONTEND_URL_ALT ? [process.env.FRONTEND_URL_ALT] : []),
  // Local dev defaults
  "http://localhost:3000",
  "http://localhost:3001",
  "http://10.0.8.42:3000",
  "http://10.0.8.42:88",
  "https://10.0.8.42",
  "https://10.0.8.42:443",
];

// Allow private network access if enabled (for office/internal deployments)
const allowPrivateNetwork = process.env.CORS_ALLOW_PRIVATE_NETWORK === "true";
const allowedOrigins = allowPrivateNetwork
  ? (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
    // Allow requests with no origin
    if (!origin) return callback(null, true);

    // Allow all origins from baseOrigins
    if (baseOrigins.includes(origin)) return callback(null, true);

    // Allow private network IPs (10.x.x.x, 172.16-31.x.x, 192.168.x.x)
    try {
      const url = new URL(origin);
      const hostname = url.hostname;
      const privateRanges = [
        /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/,
        /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/,
        /^192\.168\.\d{1,3}\.\d{1,3}$/,
      ];
      const isPrivate = privateRanges.some((range) => range.test(hostname));
      callback(null, isPrivate);
    } catch {
      callback(null, false);
    }
  }
  : baseOrigins;

// Initialize Socket.IO with simplified handlers and robust CORS validation
const io: any = initializeSocket(server, {
  origins: baseOrigins,
  allowPrivateNetwork,
});

// Make io available to routes
app.set("io", io);

// Function to check if port is available
const isPortAvailable = (port: number): Promise<boolean> => {
  return new Promise((resolve) => {
    const server = createNetServer();
    server.listen(port, () => {
      server.once("close", () => resolve(true));
      server.close();
    });
    server.on("error", () => resolve(false));
  });
};

// Function to find available port
const findAvailablePort = async (startPort: number, maxAttempts: number = 10): Promise<number> => {
  for (let i = 0; i < maxAttempts; i++) {
    const port = startPort + i;
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
};

// Initialize database with test users
const initializeApp = async () => {
  try {
    // Test main database connection
    const isConnected = await testMainConnection();
    if (!isConnected) {
      throw new Error("Failed to connect to main database");
    }

    // Test monev2025 database connection
    const isMonevConnected = await testConnectionMonev2025();
    if (!isMonevConnected) {
      logger.warn("⚠️  Monev2025 database connection failed - dashboard features may not work");
    }

    // Test Nadine database connection
    const isNadineConnected = await testNadineConnection();
    if (!isNadineConnected) {
      logger.warn("⚠️  Nadine database connection failed - Nadine features may not work");
    }

    // Database schema is managed via migrations - no auto-sync on startup
    // const syncResult = await syncDatabase(false);
    logger.info("[Database] Schema sync skipped (managed via migrations)");

    // Sync Nadine database
    const syncNadineResult = await syncNadineDatabase(false);
    if (!syncNadineResult) {
      logger.info("Nadine Database sync skipped. Continuing...");
    }

    // Initialize test users
    await initializeTestUsers();

    // Session cleanup job - runs every hour to remove expired sessions from DB
    setInterval(
      async () => {
        try {
          const { Session } = await import("./models/index.js");
          const { Op } = await import("sequelize");
          const now = Date.now();
          const deleted = await Session.destroy({
            where: {
              absoluteExpiresAt: { [Op.lt]: now },
            },
          });
          if (deleted > 0) {
            logger.info(`[Cleanup] Deleted ${deleted} expired sessions`);
          }
        } catch (error: any) {
          logger.error("[Cleanup] Session cleanup failed:", error?.message);
        }
      },
      60 * 60 * 1000,
    ); // Every hour

    logger.info("[Session] Cleanup job started (runs hourly)");

    // Initialize security services (token versioning)
    try {
      const { initializeServices } = await import("./services/core/initServices.js");
      await initializeServices(cache.getClient());
      logger.info("[Security] Services initialized (token versioning)");
    } catch (securityError: any) {
      logger.error(`❌ Failed to initialize security services: ${securityError.message}`);
      throw securityError;
    }

    // Check port availability.
    // In production, fail fast so reverse-proxy upstreams stay deterministic.
    let serverPort: number = PORT;
    if (!(await isPortAvailable(PORT))) {
      if (NODE_ENV === "production") {
        logger.error(
          `Port conflict in production: configured port ${PORT} is already in use. ` +
          "Refusing automatic fallback port selection.",
        );
        throw new Error(
          `Port ${PORT} is already in use. Fix the conflict or update reverse-proxy upstream config.`,
        );
      }

      logger.warn(`Port ${PORT} is already in use, searching for alternative...`);
      try {
        serverPort = await findAvailablePort(Number(PORT));
        logger.info(`Found available port: ${serverPort}`);
      } catch (portError: any) {
        logger.error(`Port conflict: ${PORT} is in use and no alternatives found`);
        throw new Error(`Port conflict: ${PORT} is in use and no alternatives found`);
      }
    }

    // Validate SID TTL configuration
    try {
      const cfg = sessionConfig;
      validateSidTTLAtStartup({
        sessionVerificationTTLSeconds: Number(CACHE_TTL_CONFIG.authVerification),
        inactivityTimeoutSeconds: Math.floor(cfg.sessionTimeout / 1000),
        absoluteTimeoutSeconds: Math.floor(cfg.absoluteTimeout / 1000),
        cookieMaxAgeMs: Number(cfg.sessionTimeout),
        cacheAuthVerificationSeconds: Number(CACHE_TTL_CONFIG.authVerification),
      });
      logger.info("[Session] TTL configuration validated");
    } catch (e: any) {
      logger.error("SID TTL configuration invalid:", { error: e?.message });
      throw e;
    }

    // Start server with error handling
    // Bind to 0.0.0.0 to accept connections from outside the container
    server.on("error", (error: any) => {
      logger.error(`Server error: ${error.message}`, { error: error.stack, code: error.code });
      if (error.code === "EADDRINUSE") {
        logger.error(`Port ${serverPort} is already in use`);
      }
      process.exit(1);
    });

    server.on("listening", () => {
      // Condensed startup summary
      logger.info(`[Server] Ready on port ${serverPort} (${NODE_ENV}, API: ${API_PREFIX})`);

      if (serverPort !== PORT) {
        logger.warn(`Server started on port ${serverPort} instead of configured port ${PORT}`);
      }

      // Optional: show test accounts only when explicitly enabled
      if (NODE_ENV === "development" && process.env.LOG_TEST_ACCOUNTS === "true") {
        logger.debug(
          "Test accounts available: superadmin, coadmin, kantorpusat, kanwil, kppn, user",
        );
      }
    });

    server.listen(serverPort, "0.0.0.0");
    logger.debug(`[Server] Binding to 0.0.0.0:${serverPort}...`);
  } catch (error: any) {
    logger.error(`Failed to initialize application: ${error.message}`);
    process.exit(1);
  }
};

// Handle server errors (moved outside initializeApp)
server.on("error", (error: any) => {
  // Log server errors for visibility
  logger.error("HTTP server error", { message: error?.message, stack: error?.stack });
});

// Handle graceful shutdown
process.on("SIGTERM", () => {
  logger.info("SIGTERM signal received: closing HTTP server");
  server.close(async () => {
    await sequelize.close();
    try {
      io?.close?.();
    } catch { }
    logger.info("HTTP server and database connection closed");
    process.exit(0);
  });
});

process.on("SIGINT", () => {
  logger.info("SIGINT signal received: closing HTTP server");
  server.close(async () => {
    await sequelize.close();
    try {
      io?.close?.();
    } catch { }
    logger.info("HTTP server and database connection closed");
    process.exit(0);
  });
});

// Process-level error handlers are configured in logger.ts

// Start the application
initializeApp();
