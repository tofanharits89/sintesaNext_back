// Load environment variables FIRST before any other imports
import dotenv from "dotenv";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Priority: .env.local > .env.dev > .env
const envFile = process.env.ENV_FILE || '.env.local';
const envPath = join(__dirname, '..', envFile);
const result = dotenv.config({ path: envPath });



// Fallback to .env if specific file doesn't exist
if (result.error) {
  dotenv.config({ path: join(__dirname, '..', '.env') });
}

// Now import everything else after env is loaded
import { helmetWithCSP } from "./config/security.js";
import { createServer } from "http";
import { createServer as createNetServer } from "net";

// Import configurations
import logger from "./config/logger.js";
import { createApp } from "./app.js";
import { buildCorsOptions } from "./config/cors.js";
import sequelize, { testConnection, syncDatabase } from "./config/sequelize.js";

// Import utilities
import { initializeTestUsers } from "./utils/initDatabase.js";
import { initSessionCleanup } from "./services/sessionService.js";
import { initializeBackendCacheWarming } from "./services/cacheWarmingService.js";

// Import middleware
import { healthCache, staticCache } from "./middleware/cacheMiddleware.js";
import { sessionMiddleware } from "./middleware/sessionMiddleware.js";

// Import routes that remain server-only
import sessionRoutes from "./routes/session.routes.js";
import whatsappRoutes from "./routes/whatsappRoutes.js";
import transferDaerahRoutes from "./routes/transferDaerahRoutes.js";

// Import Socket.IO handlers
import { initializeSocket } from "./socket/socket.handlers.js";
import { sessionCache } from "./services/redisCache.js";

// Build Express app via app builder, injecting server-specific middleware and routes
const app = createApp(
  // prepend: trust proxy and server-specific early routes (health with cache)
  (app) => {
    if (process.env.TRUST_PROXY === "true" || process.env.NODE_ENV === "production") {
      app.set("trust proxy", true);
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
          description: "This endpoint always returns the same data to test ETag-based conditional requests",
          version: "1.0.0",
          created: "2025-01-08T10:00:00.000Z",
        },
        cachingTest: true,
      };
      res.status(200).json(staticData);
    });
  },
  // beforeSecurity: inject session middleware before CSRF/routes
  (app) => {
    app.use(sessionMiddleware);
  },
  // append: apply CSP and server-only routes
  (app) => {
    app.use(helmetWithCSP());
  },
);

const server = createServer(app);

// Configuration
const PORT: number = Number(process.env.PORT) || 88;
const API_PREFIX = process.env.API_PREFIX || "/api/v1";
const NODE_ENV = process.env.NODE_ENV || "development";
const corsOptions = buildCorsOptions();

// Derive a concrete allowlist array for Socket.IO from env/config
const allowedOrigins = Array.from(
  new Set([
    ...((process.env.CORS_ALLOWLIST || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)),
    ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : []),
    ...(process.env.FRONTEND_URL_ALT ? [process.env.FRONTEND_URL_ALT] : []),
    // Local dev defaults
    "http://localhost:3000",
    "http://localhost:3001",
  ]),
);

// Server-only API routes that are not part of the app builder
app.use(`${API_PREFIX}/whatsapp`, whatsappRoutes);
app.use(`${API_PREFIX}/sessions`, sessionRoutes);
app.use(`${API_PREFIX}/transfer-daerah`, transferDaerahRoutes);

// Initialize Socket.IO (use explicit allowlist because Socket.IO doesn't accept a function origin)
const io: any = initializeSocket(server, allowedOrigins);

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
    // Test database connection
    const isConnected = await testConnection();
    if (!isConnected) {
      throw new Error("Failed to connect to MySQL database");
    }

    // Sync database models (create tables if they don't exist)
    await syncDatabase(false); // Set to true to drop and recreate tables

    // Initialize test users
    await initializeTestUsers();

    // Initialize session cleanup scheduler
    initSessionCleanup();
    logger.info("Session cleanup scheduler initialized");

    // Initialize backend cache warming
    await initializeBackendCacheWarming();
    logger.info("Backend cache warming initialized");

    // Initialize cache services with security-optimized TTL configuration
    const { cacheInitService } = await import("./services/cacheInitService.js");
    await cacheInitService.initialize();
    logger.info("Cache services initialized with security-optimized configuration");

    // Initialize security services (distributed locks, token versioning)
    try {
      const { initializeServices } = await import("./services/initServices.js");
      const { redis } = await import("./services/redisCache.js");
      await initializeServices(redis);
      logger.info("✅ Security services initialized (distributed locks, token versioning)");
    } catch (securityError: any) {
      logger.error(`❌ Failed to initialize security services: ${securityError.message}`);
      throw securityError;
    }

    // Check if port is available, find alternative if needed
    let serverPort: number = PORT;
    if (!(await isPortAvailable(PORT))) {
      logger.warn(`Port ${PORT} is already in use, searching for alternative...`);
      try {
        serverPort = await findAvailablePort(Number(PORT));
        logger.info(`Found available port: ${serverPort}`);
      } catch (portError: any) {
        logger.error(`Port conflict: ${PORT} is in use and no alternatives found`);
        throw new Error(`Port conflict: ${PORT} is in use and no alternatives found`);
      }
    }

    // Start server with error handling
    // Bind to 0.0.0.0 to accept connections from outside the container
    server.on('error', (error: any) => {
      logger.error(`Server error: ${error.message}`, { error: error.stack, code: error.code });
      if (error.code === 'EADDRINUSE') {
        logger.error(`Port ${serverPort} is already in use`);
      }
      process.exit(1);
    });
    
    server.on('listening', () => {
      logger.info(`Server is running on port ${serverPort}`);
      logger.info(`API available at http://localhost:${serverPort}${API_PREFIX}`);
      logger.info(`WebSocket server is ready`);
      logger.info(`Environment: ${NODE_ENV}`);
      logger.info(`JWT authentication enabled`);
      logger.info(`Winston logging enabled`);
      logger.info(
        `MySQL database connected: ${process.env.DB_NAME} at ${process.env.DB_HOST}:${process.env.DB_PORT}`,
      );
      logger.info(`Socket.IO enabled at path: ${process.env.SOCKET_IO_PATH || "/socket.io"}`);

      if (serverPort !== PORT) {
        logger.warn(`Server started on port ${serverPort} instead of configured port ${PORT}`);
      }

      // Log test accounts for development
      if (NODE_ENV === "development") {
        logger.info("Test accounts available:");
        logger.info("   - superadmin/admin123 (Super Admin)");
        logger.info("   - coadmin/admin123 (Co-Admin)");
        logger.info("   - kantorpusat/user123 (Kantor Pusat)");
        logger.info("   - kanwil/user123 (Kanwil DJPb)");
        logger.info("   - kppn/user123 (KPPN)");
        logger.info("   - user/user123 (User Lainnya)");
      }
    });
    
    // Start listening
    server.listen(serverPort, '0.0.0.0');
    logger.info(`Attempting to bind server to 0.0.0.0:${serverPort}...`);
  } catch (error: any) {
    logger.error(`Failed to initialize application: ${error.message}`);
    process.exit(1);
  }
};

// Handle server errors (moved outside initializeApp)
server.on("error", (error: any) => {
  if (false) {
  }
});

// Handle graceful shutdown
process.on("SIGTERM", () => {
  logger.info("SIGTERM signal received: closing HTTP server");
  server.close(async () => {
    // Shutdown cache services
    try {
      const { cacheInitService } = await import("./services/cacheInitService.js");
      await cacheInitService.shutdown();
    } catch (error: any) {
      logger.warn(`Cache shutdown error: ${error.message}`);
    }
    
    await sequelize.close();
    try { io?.close?.(); } catch {}
    try { await (sessionCache as any)?.close?.(); } catch {}
    logger.info("HTTP server and database connection closed");
    process.exit(0);
  });
});

process.on("SIGINT", () => {
  logger.info("SIGINT signal received: closing HTTP server");
  server.close(async () => {
    // Shutdown cache services
    try {
      const { cacheInitService } = await import("./services/cacheInitService.js");
      await cacheInitService.shutdown();
    } catch (error: any) {
      logger.warn(`Cache shutdown error: ${error.message}`);
    }
    
    await sequelize.close();
    try { io?.close?.(); } catch {}
    try { await (sessionCache as any)?.close?.(); } catch {}
    logger.info("HTTP server and database connection closed");
    process.exit(0);
  });
});

// Handle uncaught exceptions
process.on("uncaughtException", (error) => {
  logger.error("Uncaught Exception:", error);
  process.exit(1);
});

process.on("unhandledRejection", (reason, promise) => {
  logger.error("Unhandled Rejection at:", promise as any, "reason:", reason as any);
  process.exit(1);
});

// Start the application
initializeApp();
