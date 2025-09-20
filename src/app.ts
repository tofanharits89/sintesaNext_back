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

// Import configurations
import logger from "./config/logger.js";

// Import error handling middleware
import errorHandler, {
  addRequestId,
  notFoundHandler,
  csrfErrorHandler,
  rateLimitErrorHandler,
  jwtErrorHandler,
  fileUploadErrorHandler,
} from "./middleware/errorHandler.js";

// Import cache middleware
import { healthCache, staticCache, noCache, apiCache } from "./middleware/cacheMiddleware.js";

// Import routes
import authRoutes from "./routes/authRoutes.js";
import authHealthRoutes from "./routes/auth-health.js";
import healthRoutes from "./routes/health.js";
import phase1HealthRoutes from "./routes/healthRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import messagingRoutes from "./routes/messagingRoutes.js";
import analyticsRoutes from "./routes/analytics.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import carisatkerRoutes from "./routes/carisatkerRoutes.js";
import inquiryDataRoutes from "./routes/inquiryDataRoutes.js";
import savedQueryRoutes from "./routes/savedQueryRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";

// Load environment variables (quiet to suppress console tips)
dotenv.config({ quiet: true });

// Create Express app
const app = express();

// Configuration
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
    ].filter(Boolean);

    // In development, allow any localhost/127.0.0.1 port
    const isLocalhost = (url) => {
      try {
        const u = new URL(url);
        const hostMatch = ["localhost", "127.0.0.1"].includes(u.hostname);
        return hostMatch && /^\d+$/.test((u.port || "").toString());
      } catch {
        return false;
      }
    };

    // Allow requests with no origin (like mobile apps or curl requests)
    if (
      !origin ||
      allowedOrigins.indexOf(origin) !== -1 ||
      (NODE_ENV !== "production" && isLocalhost(origin))
    ) {
      callback(null, true);
    } else {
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

// Compression middleware configuration
const compressionOptions = {
  // Enable Brotli compression (highest priority)
  brotli: {
    enabled: true,
    zlib: {
      level: 6, // Balanced compression level (1-11)
      chunkSize: 1024,
    },
  },
  // Fallback to gzip/deflate
  level: 6, // gzip compression level (1-9)
  threshold: 1024, // Only compress responses > 1KB
  filter: (req, res) => {
    // Don't compress if client doesn't accept encoding
    if (req.headers["x-no-compression"]) {
      return false;
    }
    // Use compression filter function
    return compression.filter(req, res);
  },
  // Custom compression for different content types
  chunkSize: 1024,
  windowBits: 15,
  memLevel: 8,
};

// Apply middleware
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);
app.use(cors(corsOptions));
// Apply compression middleware early for optimal performance
app.use(compression(compressionOptions));
// Parse cookies before CSRF middleware
app.use(cookieParser());
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Add request ID for tracking
app.use(addRequestId);

// Logging middleware
app.use(morgan("combined", { stream: logger.stream }));

// Apply rate limiting to API routes (disabled in test to avoid flakiness)
if (NODE_ENV !== "test") {
  app.use(API_PREFIX, limiter);
}

// CSRF Protection - use cookie-based tokens
// IMPORTANT: use a separate httpOnly cookie to store the CSRF secret (e.g., "_csrf")
// and expose the actual token to the browser via a different readable cookie ("XSRF-TOKEN").
// Using the same cookie name for both will overwrite the secret and cause EBADCSRFTOKEN errors.
const SHOULD_USE_CSRF = NODE_ENV !== "test";
const csrfProtection = SHOULD_USE_CSRF
  ? csrf({
      cookie: {
        key: "_csrf", // secret storage cookie (httpOnly)
        httpOnly: true,
        sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
        secure: process.env.NODE_ENV === "production",
      },
    })
  : (req, _res, next) => next();

// Expose a route to fetch CSRF token for the frontend (no cache for security)
app.get(`${API_PREFIX}/csrf-token`, noCache(), csrfProtection, (req, res) => {
  try {
    // In tests, provide a stable dummy token to keep integration tests simple
    const token = SHOULD_USE_CSRF ? req.csrfToken?.() : "test-csrf-token";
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

// Health check endpoint with caching (before CSRF protection)
app.get("/health", (req, res) => {
  // Health endpoint accessed
  res.status(200).json({
    status: "healthy",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: NODE_ENV,
  });
});

// Root endpoint with static caching (before CSRF protection)
app.get("/", staticCache(), (req, res) => {
  // Root endpoint accessed
  res.json({
    name: "Sintesa Backend API",
    version: "1.0.0",
    status: "running",
    timestamp: new Date().toISOString(),
  });
});

// Simple test endpoint without middleware (before CSRF protection)
app.get("/test-simple", (req, res) => {
  // Simple test endpoint accessed
  res.json({ message: "Simple test", timestamp: new Date().toISOString() });
});

// Test endpoint for compression and caching (before CSRF protection)
app.get("/test-compression", staticCache(), (req, res) => {
  // Test compression endpoint accessed
  const largeData = {
    message: "This is a test endpoint for compression and caching",
    data: Array.from({ length: 100 }, (_, i) => ({
      id: i + 1,
      name: `Item ${i + 1}`,
      description: `This is a detailed description for item ${i + 1} with lots of text to make the response larger and trigger compression. Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.`,
      timestamp: new Date().toISOString(),
      metadata: {
        category: `Category ${(i % 5) + 1}`,
        tags: [`tag${i}`, `tag${i + 1}`, `tag${i + 2}`],
        properties: {
          color: `#${Math.floor(Math.random() * 16777215).toString(16)}`,
          size: Math.floor(Math.random() * 100) + 1,
          weight: Math.floor(Math.random() * 1000) + 1,
        },
      },
    })),
    timestamp: new Date().toISOString(),
    totalItems: 100,
  };
  res.json(largeData);
});

// Apply CSRF protection to API routes only (not to test routes)
app.use(API_PREFIX, csrfProtection);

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
    // ignore if token cannot be generated (e.g., for GET on excluded routes)
  }
  next();
});

// Apply cache middleware to API routes (disabled in test to avoid stale reads in suites)
// NOTE:
//  - We intentionally skip apiCache in NODE_ENV === "test" so that Jest suites
//    which mutate data (create/delete) and immediately read it back are not served
//    stale cached responses. This primarily affects routes like saved-queries,
//    analytics, and dashboard where tests assert fresh counts or post-delete 404.
//  - This guard changes TEST-ONLY behavior. Production and development keep
//    caching enabled for performance.
//  - To locally simulate production caching while running the server manually,
//    start with NODE_ENV=development and run the app outside Jest.
//  - If a specific suite needs caching, it should mount its own cache middleware
//    within the test harness rather than relying on the global app instance.
if (NODE_ENV !== "test") {
  app.use(API_PREFIX, apiCache());
}

// API Routes
try {
  app.use(`${API_PREFIX}/health`, healthRoutes);
  app.use(`${API_PREFIX}/health`, phase1HealthRoutes);
  app.use(`${API_PREFIX}/auth`, authHealthRoutes);
  app.use(`${API_PREFIX}/auth`, authRoutes);
  // Expose unversioned auth routes for frontend compatibility (e.g., /api/auth/refresh)
  app.use(`/api/auth`, authHealthRoutes);
  app.use(`/api/auth`, authRoutes);
  app.use(`${API_PREFIX}/users`, userRoutes);
  app.use(`${API_PREFIX}/notifications`, notificationRoutes);
  app.use(`${API_PREFIX}/messaging`, messagingRoutes);
  app.use(`${API_PREFIX}/analytics`, analyticsRoutes);
  app.use(`${API_PREFIX}/dashboard`, dashboardRoutes);
  app.use(`${API_PREFIX}/carisatker`, (req, res, next) => {
    if (process.env.NODE_ENV === "test") {
      console.log(`[ROUTE DEBUG] Hitting ${API_PREFIX}/carisatker route: ${req.method} ${req.originalUrl}`);
    }
    next();
  }, carisatkerRoutes);
  app.use(`${API_PREFIX}/inquiry-data`, inquiryDataRoutes);
  app.use(`${API_PREFIX}/saved-queries`, savedQueryRoutes);
  // Mount cache routes only outside of test to avoid TS/JS export mismatches during unit tests
  if (NODE_ENV !== "test") {
    (async () => {
      try {
        const cacheMod = await import("./routes/cacheRoutes.js");
        app.use(`${API_PREFIX}/cache`, cacheMod.default);
      } catch (error) {
        console.error("Failed to load cache routes:", error);
      }
    })();
  }
  // Add alias route for frontend compatibility
  app.use("/api/satker", (req, res, next) => {
    if (process.env.NODE_ENV === "test") {
      console.log(`[ROUTE DEBUG] Hitting /api/satker alias route: ${req.method} ${req.originalUrl}`);
    }
    next();
  }, carisatkerRoutes);
} catch (e) {
  if (process.env.NODE_ENV === "test") {
    // Surface route mounting failures clearly in Jest output
    console.error("[TestInit] Route mounting failed:", e);
  }
  throw e;
}

// Specific error handlers (order matters)
app.use(csrfErrorHandler);
app.use(rateLimitErrorHandler);
app.use(jwtErrorHandler);
app.use(fileUploadErrorHandler);

// 404 handler - must come before global error handler
app.use(notFoundHandler);

// Global error handling middleware - must be last
app.use(errorHandler);

export { app };
