import { validateSecrets } from "./config/secrets.js";
import express, { Request, Response, NextFunction, RequestHandler } from "express";
import cors from "cors";
import { baseHelmet } from "./config/security.js";
import morgan from "morgan";
import dotenv from "dotenv";
import cookieParser from "cookie-parser";
import { doubleCsrf } from "csrf-csrf";
import compression from "compression";

// Import configurations
import logger from "./config/logger.js";
import { buildCorsOptions } from "./config/cors.js";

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
import { staticCache, noCache, apiCache } from "./middleware/cacheMiddleware.js";
import { generalRateLimit } from "./middleware/rateLimitMiddleware.js";
import { sessionCache } from "./services/redisCache.js";
import { checkIPBlock } from "./middleware/ipBlocker.js";
import { securityHeadersMiddleware, authSecurityHeaders, cspReportHandler } from "./middleware/securityHeaders.js";
import { inputSanitizationMiddleware } from "./middleware/inputSanitizationMiddleware.js";

// Import routes
import authRoutes from "./routes/authRoutes.js";
import authHealthRoutes from "./routes/auth-health.js";
import sessionRoutes from "./routes/sessionRoutes.js";
import healthRoutes from "./routes/health.js";
import phase1HealthRoutes from "./routes/healthRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import messagingRoutes from "./routes/messagingRoutes.js";
import analyticsRoutes from "./routes/analytics.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import cacheRoutes from "./routes/cacheRoutes.js";
import cacheDebugRoutes from "./routes/cache-debug.routes.js";
import carisatkerRoutes from "./routes/carisatkerRoutes.js";
import inquiryDataRoutes from "./routes/inquiryDataRoutes.js";
import savedQueryRoutes from "./routes/savedQueryRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import supplierAnalyticsRoutes from "./routes/supplierAnalyticsRoutes.js";
import transferDaerahRoutes from "./routes/transferDaerahRoutes.js";

// Note: dotenv is loaded in server.ts before this module is imported

// Factory to create and configure the Express app
function createApp(
  prepend?: (app: express.Express) => void,
  beforeSecurity?: (app: express.Express) => void,
  append?: (app: express.Express) => void,
) {
  // Validate environment variables
  validateSecrets();
  
  const app = express();

// Configuration
const API_PREFIX = process.env.API_PREFIX || "/api/v1";
const NODE_ENV = process.env.NODE_ENV || "development";

// CORS configuration (centralized)
const corsOptions = buildCorsOptions();

// Rate limiting configuration (Redis-backed via generalRateLimit)
const WINDOW_SECONDS = Number.parseInt(process.env.RATE_LIMIT_WINDOW_SECONDS || "900", 10); // 15 minutes
const MAX_REQ = Number.parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || "450", 10);

// Compression middleware configuration
const compressionOptions = {
  // Fallback to gzip/deflate
  level: 6, // gzip compression level (1-9)
  threshold: 1024, // Only compress responses > 1KB
  filter: (req: Request, res: Response) => {
    // Don't compress if client doesn't accept encoding
    if (req.headers["x-no-compression"]) {
      return false;
    }
    // Use compression filter function
    return (compression as any).filter(req, res);
  },
  // Custom compression for different content types
  chunkSize: 1024,
  windowBits: 15,
  memLevel: 8,
};

  // Allow caller to inject early middleware (e.g., trust proxy, session) before core stack
  if (typeof prepend === "function") {
    prepend(app);
  }

  // Apply middleware
  app.use(baseHelmet());
  app.use(cors(corsOptions));
  // Apply compression middleware early for optimal performance
  app.use(compression(compressionOptions));
  // Parse cookies before CSRF middleware
  app.use(cookieParser());
  app.use(express.json({ limit: "10mb" }));
  app.use(express.urlencoded({ extended: true, limit: "10mb" }));

  // SECURITY FIX (Issue #10): Input sanitization middleware
  // Sanitize all incoming data (body, query, params) to prevent XSS, injection attacks
  // Applied after body parsing but before any route handlers
  app.use(inputSanitizationMiddleware());

  // Add request ID for tracking
  app.use(addRequestId);

  // Security headers middleware (add comprehensive security headers)
  app.use(securityHeadersMiddleware);

  // IP blocking middleware (check for blocked IPs early)
  app.use(checkIPBlock);

  // Duration tracking middleware for request timing
  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = process.hrtime.bigint();
    res.on("finish", () => {
      const end = process.hrtime.bigint();
      const durationMs = Number(end - start) / 1_000_000;
      // Store for morgan and potential downstream consumers
      (res.locals as any).durationMs = durationMs;
    });
    next();
  });
  // Logging middleware
  // Add request-id token and use a custom format to include it for correlation
  morgan.token("id", (req: any) => (req as any).id || "-");
  morgan.token("dur", (_req, res) => {
    const v = (res as any).locals?.durationMs;
    return typeof v === "number" ? v.toFixed(2) : "-";
  });
  const morganFormat =
    ":remote-addr - :remote-user [:date[clf]] \":method :url HTTP/:http-version\" :status :res[content-length] \":referrer\" \":user-agent\" req_id=:id dur_ms=:dur";
  app.use(morgan(morganFormat, { stream: (logger as any).stream }));

// Apply Redis-backed rate limiting to API routes
// SECURITY: Tiered rate limiting for different endpoint types

// CRITICAL: Strict rate limiting for authentication endpoints (always enabled)
// These limits apply even in development to prevent brute force attacks
const authLoginRateLimit = generalRateLimit("auth-login", 60, 5); // 5 attempts per minute
const authRefreshRateLimit = generalRateLimit("auth-refresh", 60, 10); // 10 refreshes per minute
const authRegisterRateLimit = generalRateLimit("auth-register", 300, 3); // 3 registrations per 5 minutes

// Apply strict auth rate limits (ALWAYS enabled, even in development)
app.use(`${API_PREFIX}/auth/login`, authLoginRateLimit);
app.use(`/api/auth/login`, authLoginRateLimit); // Unversioned route
app.use(`${API_PREFIX}/auth/refresh`, authRefreshRateLimit);
app.use(`/api/auth/refresh`, authRefreshRateLimit); // Unversioned route
app.use(`${API_PREFIX}/auth/register`, authRegisterRateLimit);
app.use(`/api/auth/register`, authRegisterRateLimit); // Unversioned route

// Moderate rate limiting for general API endpoints (production only)
// In development, we want to allow auto-retries to succeed without hitting rate limits
if (NODE_ENV === "production") {
  app.use(
    API_PREFIX,
    generalRateLimit(
      "api",
      Math.max(1, Math.floor(WINDOW_SECONDS)),
      Math.max(1, Math.floor(MAX_REQ))
    )
  );
}
  

// CSRF Protection - use double-submit cookie pattern with csrf-csrf
// SECURITY FIX (Issue #9): Enable CSRF in development to catch bugs early
// Only disable in test environment or when explicitly disabled via CSRF_ENABLED=false
const SHOULD_USE_CSRF = NODE_ENV !== "test" && process.env.CSRF_ENABLED !== "false";
const csrfCookieSecure = process.env.COOKIE_SECURE === "true" ? true : 
                         process.env.COOKIE_SECURE === "false" ? false : 
                         false;
const csrfCookieSameSite = (process.env.COOKIE_SAME_SITE as any) || "lax";

// Initialize csrf-csrf with double-submit cookie configuration
// Note: csrf-csrf uses two cookies:
// 1. An httpOnly cookie (cookieName) to store the signed token - not readable by JS
// 2. The token itself is returned and should be sent in the x-csrf-token header
// We'll also set it in XSRF-TOKEN cookie for frontend compatibility
const {
  generateCsrfToken, // Used to generate a CSRF token
  doubleCsrfProtection, // Middleware to validate CSRF tokens
} = doubleCsrf({
  getSecret: () => process.env.CSRF_SECRET || "default-csrf-secret-change-in-production",
  getSessionIdentifier: (req) => req.sessionID || "",
  cookieName: csrfCookieSecure ? "__Host-psifi.x-csrf-token" : "psifi.x-csrf-token",
  cookieOptions: {
    httpOnly: true,
    sameSite: csrfCookieSameSite,
    secure: csrfCookieSecure,
    path: "/",
  },
  size: 64,
  ignoredMethods: ["GET", "HEAD", "OPTIONS"],
  getCsrfTokenFromRequest: (req) => req.headers["x-csrf-token"] as string,
});

const csrfProtection: RequestHandler = SHOULD_USE_CSRF
  ? (doubleCsrfProtection as unknown as RequestHandler)
  : ((req: Request, _res: Response, next: NextFunction) => next());

// Expose a route to fetch CSRF token for the frontend (no cache for security)
app.get(`${API_PREFIX}/csrf-token`, noCache(), async (req: Request, res: Response) => {
  try {
    // In tests, provide a stable dummy token to keep integration tests simple
    const token = SHOULD_USE_CSRF ? generateCsrfToken(req, res) : "test-csrf-token";
    
    // Also set the token in XSRF-TOKEN cookie for frontend compatibility
    // This cookie is readable by JavaScript (not httpOnly) so the frontend can access it
    if (token && SHOULD_USE_CSRF) {
      const { getCSRFTokenCookieOptions } = await import("./config/cookies.js");
      res.cookie("XSRF-TOKEN", token, getCSRFTokenCookieOptions());
    }
    
    res.status(200).json({ success: true, token });
  } catch (e) {
    res.status(500).json({ success: false, message: "Failed to generate CSRF token" });
  }
});

// CSP Report endpoint (before CSRF protection)
app.post(`${API_PREFIX}/csp-report`, express.json({ type: 'application/csp-report' }), cspReportHandler);

// Health check endpoint with caching (before CSRF protection)
const healthHandler = (req: Request, res: Response) => {
  res.status(200).json({
    status: "healthy",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: NODE_ENV,
  });
};
app.get("/health", healthHandler);
app.get("/api/health", healthHandler);

// Liveness probe - light-weight, no external deps
app.get("/healthz", (req: Request, res: Response) => {
  res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
});

// Readiness probe - checks DB and Redis
app.get("/readyz", async (_req: Request, res: Response) => {
  const checks: Record<string, any> = { ts: new Date().toISOString() };
  let dbOk = false;
  let redisOk = false;
  try {
    const mod = await import("./config/sequelize.js");
    const { testConnection } = mod as any;
    dbOk = typeof testConnection === "function" ? await testConnection() : false;
  } catch (e: any) {
    checks.dbError = e?.message || String(e);
  }
  try {
    const client = (sessionCache as any).getClient?.();
    if (client) {
      await client.ping();
      redisOk = true;
    } else {
      redisOk = false;
    }
  } catch (e: any) {
    checks.redisError = e?.message || String(e);
  }
  const ready = dbOk && redisOk;
  res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "not_ready", db: dbOk, redis: redisOk, ...checks });
});

// Root endpoint with static caching (before CSRF protection)
app.get("/", staticCache(), (req: Request, res: Response) => {
  // Root endpoint accessed
  res.json({
    name: "Sintesa Backend API",
    version: "1.0.0",
    status: "running",
    timestamp: new Date().toISOString(),
  });
});

// Simple test endpoint without middleware (before CSRF protection)
app.get("/test-simple", (req: Request, res: Response) => {
  // Simple test endpoint accessed
  res.json({ message: "Simple test", timestamp: new Date().toISOString() });
});

// Test endpoint for compression and caching (before CSRF protection)
app.get("/test-compression", staticCache(), (req: Request, res: Response) => {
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

// Apply CSRF protection to both versioned and unversioned API routes
// IMPORTANT: Exclude refresh token endpoints from CSRF to prevent circular dependency
// (refresh is needed to recover from expired sessions, but CSRF tokens expire with sessions)
const csrfExemptPaths = [
  '/api/v1/auth/refresh-token',
  '/api/v1/auth/refresh',
  '/api/auth/refresh-token',
  '/api/auth/refresh'
];

app.use("/api", (req: Request, res: Response, next: NextFunction) => {
  // Skip CSRF for refresh token endpoints
  if (csrfExemptPaths.some(path => req.path === path || req.path.endsWith(path))) {
    return next();
  }
  return csrfProtection(req, res, next);
});

// Guard against double application when the configured prefix already falls under "/api"
if (!API_PREFIX.startsWith("/api")) {
  app.use(API_PREFIX, (req: Request, res: Response, next: NextFunction) => {
    // Skip CSRF for refresh token endpoints
    if (csrfExemptPaths.some(path => req.path === path || req.path.endsWith(path))) {
      return next();
    }
    return csrfProtection(req, res, next);
  });
}

// Middleware to ensure CSRF token cookie is set for each request
app.use(async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Only generate CSRF token if CSRF protection is enabled
    if (SHOULD_USE_CSRF) {
      // Generate token - csrf-csrf automatically sets the httpOnly cookie
      const token = generateCsrfToken(req, res, { overwrite: false });
      
      // Also set the token in XSRF-TOKEN cookie for frontend compatibility
      // This allows the frontend to read the token from cookies
      if (token) {
        const { getCSRFTokenCookieOptions } = await import("./config/cookies.js");
        res.cookie("XSRF-TOKEN", token, getCSRFTokenCookieOptions());
      }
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
    // Apply extra security headers to auth routes
    app.use(`${API_PREFIX}/auth`, authSecurityHeaders, authHealthRoutes);
    app.use(`${API_PREFIX}/auth`, authSecurityHeaders, authRoutes);
    // Expose unversioned auth routes for frontend compatibility (e.g., /api/auth/refresh)
    app.use(`/api/auth`, authSecurityHeaders, authHealthRoutes);
    app.use(`/api/auth`, authSecurityHeaders, authRoutes);
    app.use(`${API_PREFIX}/sessions`, sessionRoutes);
    app.use(`${API_PREFIX}/users`, userRoutes);
    app.use(`${API_PREFIX}/notifications`, notificationRoutes);
    app.use(`${API_PREFIX}/messaging`, messagingRoutes);
    app.use(`${API_PREFIX}/analytics`, analyticsRoutes);
    app.use(`${API_PREFIX}/supplier-analytics`, supplierAnalyticsRoutes);
    app.use(`${API_PREFIX}/dashboard`, dashboardRoutes);
    app.use(`${API_PREFIX}/transfer-daerah`, transferDaerahRoutes);
    app.use(`${API_PREFIX}/carisatker`, (req, res, next) => {
      if (process.env.NODE_ENV === "test") {
        console.log(`[ROUTE DEBUG] Hitting ${API_PREFIX}/carisatker route: ${req.method} ${req.originalUrl}`);
      }
      next();
    }, carisatkerRoutes);
    app.use(`${API_PREFIX}/inquiry-data`, inquiryDataRoutes);
    app.use(`${API_PREFIX}/saved-queries`, savedQueryRoutes);
    // Mount cache routes for all environments
    app.use(`${API_PREFIX}/cache`, cacheRoutes);
    
    // Mount cache debug routes (admin/developer only)
    app.use(`${API_PREFIX}/debug/cache`, cacheDebugRoutes);
    
    // In tests, also expose unprefixed '/cache' for compatibility with test suite expectations
    if (NODE_ENV === "test") {
      app.use(`/cache`, cacheRoutes);
      app.use(`/debug/cache`, cacheDebugRoutes);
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

  // Allow caller to inject late middleware (e.g., CSP additions)
  if (typeof append === "function") {
    append(app);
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

  return app;
}

// Lazy default app instance to preserve existing imports/behavior
// This ensures environment variables are loaded before app creation
let _app: express.Express | null = null;
const app = new Proxy({} as express.Express, {
  get(target, prop) {
    if (!_app) {
      _app = createApp();
    }
    return (_app as any)[prop];
  }
});

export { app, createApp };
