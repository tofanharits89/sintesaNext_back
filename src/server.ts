// @ts-nocheck
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import dotenv from "dotenv";
import rateLimit from "express-rate-limit";
import cookieParser from "cookie-parser";
import csrf from "csurf";
import compression from "compression";
import { createServer } from "http";
import { createServer as createNetServer } from "net";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

// Import configurations
import logger from "./config/logger.js";
import sequelize, { testConnection, syncDatabase } from "./config/sequelize.js";

// Import utilities
import { initializeTestUsers } from "./utils/initDatabase.js";
import { initSessionCleanup } from "./services/sessionService.js";
import { initializeBackendCacheWarming } from "./services/cacheWarmingService.js";

// Import middleware
import { healthCache, staticCache, noCache } from "./middleware/cacheMiddleware.js";
import { sessionMiddleware } from "./middleware/sessionMiddleware.js";

// Import routes
import authRoutes from "./routes/authRoutes.js";
import authHealthRoutes from "./routes/auth-health.js";
import healthRoutes from "./routes/health.js";
import userRoutes from "./routes/userRoutes.js";
import messagingRoutes from "./routes/messagingRoutes.js";
import analyticsRoutes from "./routes/analytics.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import sessionRoutes from "./routes/session.routes.js";

import carisatkerRoutes from "./routes/carisatkerRoutes.js";
import inquiryDataRoutes from "./routes/inquiryDataRoutes.js";
import savedQueryRoutes from "./routes/savedQueryRoutes.js";

import whatsappRoutes from "./routes/whatsappRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import transferDaerahRoutes from "./routes/transferDaerahRoutes.js";

// Import Socket.IO handlers
import { initializeSocket } from "./socket/socket.handlers.js";

// Load environment variables (quiet to suppress console tips)
dotenv.config({ quiet: true });

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Create Express app
const app = express();
// Trust proxy when behind a reverse proxy (for correct req.ip / X-Forwarded-For handling)
if (process.env.TRUST_PROXY === "true" || process.env.NODE_ENV === "production") {
  app.set("trust proxy", true);
}
const server = createServer(app);

// Configuration
const PORT = process.env.PORT || 88;
const API_PREFIX = process.env.API_PREFIX || "/api/v1";
const NODE_ENV = process.env.NODE_ENV || "development";

// CORS configuration
const corsOptions = {
  origin: function (origin, callback) {
    const allowedOrigins = [
      "http://localhost:3000",
      "http://localhost:3001",
      "https://7qjnphnv-3000.asse.devtunnels.ms",
      process.env.FRONTEND_URL,
      process.env.FRONTEND_URL_ALT,
    ].filter(Boolean);

    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin || allowedOrigins.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      console.error(`[CORS] ❌ Origin not allowed:`, {
        origin,
        allowedOrigins,
      });
      callback(new Error("Not allowed by CORS"));
    }
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-CSRF-Token",
    "x-csrf-token",
    "X-XSRF-TOKEN",
    "x-xsrf-token",
  ],
  exposedHeaders: ["X-Total-Count"],
};

// Rate limiting configuration
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100, // limit each IP to 100 requests per windowMs
  message: "Too many requests from this IP, please try again later.",
  standardHeaders: true,
  legacyHeaders: false,
});

// Apply middleware
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'", "data:"],
        fontSrc: ["'self'", "https:", "data:"],
        connectSrc: ["'self'"],
        mediaSrc: ["'self'"],
        objectSrc: ["'none'"],
        childSrc: ["'self'"],
        frameSrc: ["'self'"],
        // Allow iframe embedding from same origin and frontend for PDF viewing
        frameAncestors: ["'self'", "http://localhost:3000"],
        formAction: ["'self'"],
        upgradeInsecureRequests: [],
      },
    },
  }),
);

// Compression middleware with Brotli support
app.use(
  compression({
    level: 6, // Compression level (0-9)
    threshold: 1024, // Only compress responses larger than 1KB
    filter: (req, res) => {
      // Don't compress responses with this request header
      if (req.headers["x-no-compression"]) {
        return false;
      }
      // Use compression filter function
      return compression.filter(req, res);
    },
  }),
);

// For browser clients using httpOnly cookies, CSRF protection is enabled below.
// If you add non-browser API clients (e.g., mobile apps) using Authorization headers only,
// consider selectively disabling CSRF for those routes.

app.use(cors(corsOptions));
// Parse cookies before CSRF middleware
app.use(cookieParser());

// Redis session middleware - must be before CSRF and auth middleware
app.use(sessionMiddleware);

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Logging middleware
app.use(morgan("combined", { stream: logger.stream }));

// Apply rate limiting to API routes
app.use(API_PREFIX, limiter);

// CSRF Protection - use cookie-based tokens
const csrfProtection = csrf({
  cookie: {
    key: "_csrf", // secret storage cookie (httpOnly)
    httpOnly: true,
    sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
    secure: process.env.NODE_ENV === "production",
  },
});

// Expose a route to fetch CSRF token for the frontend
app.get(`${API_PREFIX}/csrf-token`, csrfProtection, noCache(), (req, res) => {
  try {
    const token = req.csrfToken?.();
    if (token) {
      res.cookie("XSRF-TOKEN", token, {
        httpOnly: false,
        sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
        secure: process.env.NODE_ENV === "production",
      });
    }
    res.status(200).json({ success: true, token });
  } catch (e) {
    res.status(500).json({ success: false, message: "Failed to generate CSRF token" });
  }
});

// Apply CSRF protection to API routes after basic middlewares
app.use(csrfProtection);

// Middleware to ensure CSRF token cookie is set for each request
app.use((req, res, next) => {
  try {
    const token = req.csrfToken?.();
    if (token) {
      res.cookie("XSRF-TOKEN", token, {
        httpOnly: false,
        sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
        secure: process.env.NODE_ENV === "production",
      });
    }
  } catch (e) {
    // ignore if token cannot be generated
  }
  next();
});

// Health check endpoint with caching
app.get("/health", healthCache(), (req, res) => {
  // Health endpoint accessed
  res.status(200).json({
    status: "healthy",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: NODE_ENV,
  });
});

// Test compression endpoint with large response
app.get("/test-compression", staticCache(), (req, res) => {
  // Compression test endpoint accessed
  const largeData = {
    message: "This is a test endpoint to verify compression functionality",
    data: Array.from({ length: 100 }, (_, i) => ({
      id: i + 1,
      name: `Item ${i + 1}`,
      description: `This is a detailed description for item ${i + 1}. It contains multiple sentences to make the response larger and trigger compression. The compression middleware should automatically compress this response using gzip, deflate, or brotli depending on the client's Accept-Encoding header.`,
      metadata: {
        created: "2025-01-08T10:00:00.000Z", // Static timestamp for consistent ETag
        updated: "2025-01-08T10:00:00.000Z", // Static timestamp for consistent ETag
        version: "1.0.0",
        tags: ["test", "compression", "api", "optimization"],
      },
    })),
    timestamp: "2025-01-08T10:00:00.000Z", // Static timestamp for consistent ETag
    totalItems: 100,
    compressionTest: true,
  };
  res.status(200).json(largeData);
});

// Test caching endpoint with static response
app.get("/test-caching", staticCache(), (req, res) => {
  // Caching test endpoint accessed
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
    cachingTest: true,
  };
  res.status(200).json(staticData);
});

// API Routes
app.use(`${API_PREFIX}/health`, healthRoutes);
app.use(`${API_PREFIX}/auth`, authHealthRoutes);
app.use(`${API_PREFIX}/auth`, authRoutes);
app.use(`${API_PREFIX}/users`, userRoutes);
app.use(`${API_PREFIX}/notifications`, notificationRoutes);
app.use(`${API_PREFIX}/carisatker`, carisatkerRoutes);
app.use(`${API_PREFIX}/inquiry-data`, inquiryDataRoutes);
app.use(`${API_PREFIX}/saved-queries`, savedQueryRoutes);
// Alias for frontend compatibility
app.use("/api/satker", carisatkerRoutes);
app.use(`${API_PREFIX}/whatsapp`, whatsappRoutes);

app.use(`${API_PREFIX}/messaging`, messagingRoutes);
app.use(`${API_PREFIX}/analytics`, analyticsRoutes);
app.use(`${API_PREFIX}/sessions`, sessionRoutes);
app.use(`${API_PREFIX}/dashboard`, dashboardRoutes);
app.use(`${API_PREFIX}/transfer-daerah`, transferDaerahRoutes);

// Root endpoint
app.get("/", (req, res) => {
  res.json({
    name: "Sintesa Backend API",
    version: "1.0.0",
    status: "running",
    timestamp: new Date().toISOString(),
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
    path: req.path,
  });
});

// Error handling middleware
app.use((err, req, res, next) => {
  // Handle CSRF errors explicitly so frontend can detect and retry
  if (err.code === "EBADCSRFTOKEN") {
    return res.status(403).json({
      success: false,
      message: "Invalid CSRF token",
      error: { code: "EBADCSRFTOKEN" },
    });
  }

  logger.error(`Error: ${err.message}`, {
    stack: err.stack,
    path: req.path,
    method: req.method,
  });

  const status = err.status || 500;
  const message = NODE_ENV === "production" ? "Internal server error" : err.message;

  res.status(status).json({
    success: false,
    message,
    ...(NODE_ENV !== "production" && { stack: err.stack }),
  });
});

// Initialize Socket.IO
const io = initializeSocket(server, corsOptions);

// Make io available to routes
app.set("io", io);

// Function to check if port is available
const isPortAvailable = (port) => {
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
const findAvailablePort = async (startPort, maxAttempts = 10) => {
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
    logger.info("🧹 Session cleanup scheduler initialized");

    // Initialize backend cache warming
    await initializeBackendCacheWarming();
    logger.info("🔥 Backend cache warming initialized");

    // Check if port is available, find alternative if needed
    let serverPort = PORT;
    if (!(await isPortAvailable(PORT))) {
      logger.warn(`⚠️ Port ${PORT} is already in use, searching for alternative...`);
      try {
        serverPort = await findAvailablePort(PORT);
        logger.info(`✅ Found available port: ${serverPort}`);
      } catch (portError) {
        logger.error(`❌ ${portError.message}`);
        throw new Error(`Port conflict: ${PORT} is in use and no alternatives found`);
      }
    }

    // Start server with error handling
    server.listen(serverPort, () => {
      logger.info(`🚀 Server is running on port ${serverPort}`);
      logger.info(`📡 API available at http://localhost:${serverPort}${API_PREFIX}`);
      logger.info(`🔌 WebSocket server is ready`);
      logger.info(`🌍 Environment: ${NODE_ENV}`);
      logger.info(`🔐 JWT authentication enabled`);
      logger.info(`📊 Winston logging enabled`);
      logger.info(
        `🗄️ MySQL database connected: ${process.env.DB_NAME} at ${process.env.DB_HOST}:${process.env.DB_PORT}`,
      );
      logger.info(`⚡ Socket.IO enabled at path: ${process.env.SOCKET_IO_PATH || "/socket.io"}`);

      if (serverPort !== PORT) {
        logger.warn(`⚠️ Server started on port ${serverPort} instead of configured port ${PORT}`);
      }

      // Log test accounts for development
      if (NODE_ENV === "development") {
        logger.info("📝 Test accounts available:");
        logger.info("   - superadmin/admin123 (Super Admin)");
        logger.info("   - coadmin/admin123 (Co-Admin)");
        logger.info("   - kantorpusat/user123 (Kantor Pusat)");
        logger.info("   - kanwil/user123 (Kanwil DJPb)");
        logger.info("   - kppn/user123 (KPPN)");
        logger.info("   - user/user123 (User Lainnya)");
      }
    });

    // Handle server listen errors
    server.on("error", (error) => {
      if (error.code === "EADDRINUSE") {
        logger.error(`❌ Port ${serverPort} is already in use`);
        process.exit(1);
      } else {
        logger.error(`❌ Server error: ${error.message}`);
        process.exit(1);
      }
    });
  } catch (error) {
    logger.error(`Failed to initialize application: ${error.message}`);
    process.exit(1);
  }
};

// Handle graceful shutdown
process.on("SIGTERM", () => {
  logger.info("SIGTERM signal received: closing HTTP server");
  server.close(async () => {
    await sequelize.close();
    logger.info("HTTP server and database connection closed");
    process.exit(0);
  });
});

process.on("SIGINT", () => {
  logger.info("SIGINT signal received: closing HTTP server");
  server.close(async () => {
    await sequelize.close();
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
  logger.error("Unhandled Rejection at:", promise, "reason:", reason);
  process.exit(1);
});

// Start the application
initializeApp();
