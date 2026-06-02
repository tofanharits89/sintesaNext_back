import { validateSecrets } from "./config/secrets.js";
import express from "express";
import compression from "compression";
import { config } from "./config/index.js";
import path from "path";


import { buildCorsOptions } from "./config/cors.js";

import errorHandler, {
  notFoundHandler,
  csrfErrorHandler,
  rateLimitErrorHandler,
  fileUploadErrorHandler,
} from "./middleware/errorHandler.js";

import { redisRequestCache } from "./middleware/redisRequestCache.js";
import { generalRateLimit } from "./middleware/rateLimitMiddleware.js";
import { cspReportHandler } from "./middleware/securityHeaders.js";
import { createSimpleCsrfMiddleware } from "./middleware/simpleCsrf.js";

import { applyCoreMiddleware } from "./setup/applyCoreMiddleware.js";
import { registerHealthEndpoints } from "./setup/registerHealthEndpoints.js";
import { registerApiRoutes } from "./setup/registerApiRoutes.js";
import { initializeMonitoring } from "./setup/initializeMonitoring.js";
import { applyMetricsCollection } from "./middleware/metricsCollector.js";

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

  // Trust reverse proxy (needed for secure cookies and req.secure behind proxies)
  try { (app as any).set('trust proxy', 1); } catch { }

  // Configuration (centralized)
  const API_PREFIX = config.app.apiPrefix;
  const NODE_ENV = config.app.env;
  const AUTH_BASES = [API_PREFIX];

  // CORS configuration (centralized)
  const corsOptions = buildCorsOptions();

  // Rate limiting configuration (Redis-backed via generalRateLimit)
  const WINDOW_SECONDS = Math.floor(config.rateLimit.windowMs / 1000); // Convert ms to seconds
  const MAX_REQ = config.rateLimit.maxRequests;

  // Compression middleware configuration
  const compressionOptions: Parameters<typeof compression>[0] = {
    // Fallback to gzip/deflate
    level: 6, // gzip compression level (1-9) - default for most endpoints
    threshold: 1024, // Only compress responses > 1KB
    filter: (req: any, res: any) => {
      // Allow route handlers to signal skipping compression via a header to avoid mutating req
      if (req?.headers?.["x-no-compression"] || req?.headers?.["x-no-compress"]) {
        return false;
      }
      if (typeof res.getHeader === "function" && res.getHeader("x-no-compression")) {
        return false;
      }
      // Never compress SSE streams - compression buffers chunks and breaks real-time delivery
      if (typeof res.getHeader === "function") {
        const ct = res.getHeader("content-type");
        if (typeof ct === "string" && ct.includes("text/event-stream")) {
          return false;
        }
      }

      // Note: Custom compression levels via x-compression-level header are logged
      // but the compression middleware doesn't support per-request level changes.
      // The shared compressionOptions.level is NOT mutated to avoid race conditions.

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

  applyCoreMiddleware(app, { corsOptions, compressionOptions });

  // Mount monitoring middleware early so it wraps all routes
  try {
    app.use(applyMetricsCollection as any);
    (app as any).locals = (app as any).locals || {};
    (app as any).locals.__metricsCollectionMounted = true;
  } catch (e) {
    console.error("Failed to mount monitoring middleware early:", e);
  }

  // CSRF Protection - Apply globally after core middleware, before routes
  // SECURITY: Global CSRF protection for all state-changing operations
  // Only disable in test environment or when explicitly disabled via CSRF_ENABLED=false
  const SHOULD_USE_CSRF = NODE_ENV !== "test" && process.env.CSRF_ENABLED !== "false";

  // Exempt specific endpoints that don't need CSRF protection
  const csrfExemptPaths = [
    `${API_PREFIX}/csp-report`,
    `${API_PREFIX}/health`,
    `${API_PREFIX}/health/*`,
    `${API_PREFIX}/auth/login`,
  ];

  const csrfProtection = createSimpleCsrfMiddleware({
    enabled: SHOULD_USE_CSRF,
    exemptPaths: csrfExemptPaths,
  });

  // CSP Report endpoint (before CSRF protection)
  app.post(
    `${API_PREFIX}/csp-report`,
    express.json({ type: "application/csp-report" }),
    cspReportHandler,
  );

  // Static serving for monev_pnbp centralized uploads with legacy public fallback
  app.use('/monev_pnbp', express.static(path.join(process.cwd(), 'uploads/monev_pnbp')));
  app.use('/monev_pnbp', express.static(path.join(process.cwd(), 'public/monev_pnbp')));
  app.use(`${API_PREFIX}/monev_pnbp`, express.static(path.join(process.cwd(), 'uploads/monev_pnbp')));
  app.use(`${API_PREFIX}/monev_pnbp`, express.static(path.join(process.cwd(), 'public/monev_pnbp')));

  // Static serving for general uploads
  app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));
  app.use(`${API_PREFIX}/uploads`, express.static(path.join(process.cwd(), 'uploads')));

  registerHealthEndpoints(app, {
    apiPrefix: API_PREFIX,
    environment: NODE_ENV,
    shouldUseCsrf: SHOULD_USE_CSRF,
  });

  // Apply CSRF protection globally (after core middleware, before routes)
  app.use(csrfProtection);

  // Apply Redis-backed rate limiting to API routes
  // SECURITY: Tiered rate limiting for different endpoint types

  const authRateLimiters = {
    login: generalRateLimit("auth-login", 60, 15),
    register: generalRateLimit("auth-register", 300, 15),
  } as any;

  const generalApiRateLimit =
    NODE_ENV === "production"
      ? generalRateLimit(
        "api",
        Math.max(1, Math.floor(WINDOW_SECONDS)),
        Math.max(1, Math.floor(MAX_REQ)),
      )
      : null;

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

  const redisCacheMiddleware = NODE_ENV !== "test" ? redisRequestCache() : null;

  registerApiRoutes(app, {
    apiPrefix: API_PREFIX,
    authBases: AUTH_BASES,
    environment: NODE_ENV,
    authRateLimiters,
    generalApiRateLimit,
    redisCacheMiddleware,
    csrfProtection,
  });

  // Initialize monitoring system (after routes are registered)
  // Run asynchronously to not block app startup
  setTimeout(() => {
    initializeMonitoring(app).catch((error) => {
      console.error("Failed to initialize monitoring system:", error);
    });
  }, 1000); // Delay by 1 second to ensure app is fully started

  // Allow caller to inject late middleware (e.g., CSP additions)
  if (typeof append === "function") {
    append(app);
  }

  // Specific error handlers (order matters)
  app.use(csrfErrorHandler);
  app.use(rateLimitErrorHandler);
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
  },
});

export { app, createApp };
