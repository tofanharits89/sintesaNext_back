import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import dotenv from "dotenv";
import rateLimit from "express-rate-limit";
import cookieParser from "cookie-parser";
import csrf from "csurf";

// Import configurations
import logger from "./config/logger.js";

// Import routes
import authRoutes from "./routes/authRoutes.js";
import authHealthRoutes from "./routes/auth-health.js";
import healthRoutes from "./routes/health.js";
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
    "x-xsrf-token"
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
  })
);
app.use(cors(corsOptions));
// Parse cookies before CSRF middleware
app.use(cookieParser());
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Logging middleware
app.use(morgan("combined", { stream: logger.stream }));

// Apply rate limiting to API routes
app.use(API_PREFIX, limiter);

// CSRF Protection - use cookie-based tokens
// IMPORTANT: use a separate httpOnly cookie to store the CSRF secret (e.g., "_csrf")
// and expose the actual token to the browser via a different readable cookie ("XSRF-TOKEN").
// Using the same cookie name for both will overwrite the secret and cause EBADCSRFTOKEN errors.
const csrfProtection = csrf({
  cookie: {
    key: "_csrf", // secret storage cookie (httpOnly)
    httpOnly: true,
    sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
    secure: process.env.NODE_ENV === "production",
  },
});

// Expose a route to fetch CSRF token for the frontend
app.get(`${API_PREFIX}/csrf-token`, csrfProtection, (req, res) => {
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
    // ignore if token cannot be generated (e.g., for GET on excluded routes)
  }
  next();
});

// Health check endpoint
app.get("/health", (req, res) => {
  res.status(200).json({
    status: "healthy",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: NODE_ENV,
  });
});

// API Routes
app.use(`${API_PREFIX}/health`, healthRoutes);
app.use(`${API_PREFIX}/auth`, authHealthRoutes);
app.use(`${API_PREFIX}/auth`, authRoutes);
app.use(`${API_PREFIX}/users`, userRoutes);
app.use(`${API_PREFIX}/notifications`, notificationRoutes);
app.use(`${API_PREFIX}/messaging`, messagingRoutes);
app.use(`${API_PREFIX}/analytics`, analyticsRoutes);
app.use(`${API_PREFIX}/dashboard`, dashboardRoutes);
app.use(`${API_PREFIX}/carisatker`, carisatkerRoutes);
app.use(`${API_PREFIX}/inquiry-data`, inquiryDataRoutes);
app.use(`${API_PREFIX}/saved-queries`, savedQueryRoutes);
// Add alias route for frontend compatibility
app.use("/api/satker", carisatkerRoutes);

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
  // Handle CSRF errors explicitly
  if (err.code === "EBADCSRFTOKEN") {
    logger.warn(`CSRF token validation failed for ${req.method} ${req.path}`);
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
  const message =
    NODE_ENV === "production" ? "Internal server error" : err.message;

  res.status(status).json({
    success: false,
    message,
    ...(NODE_ENV !== "production" && { stack: err.stack }),
  });
});

export { app };
