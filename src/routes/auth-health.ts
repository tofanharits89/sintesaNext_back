/**
 * Authentication Health Check Endpoint (TypeScript)
 *
 * Provides health status and diagnostics for authentication system
 */

import express from "express";
import { authenticate } from "../middleware/auth.js";
import { healthCache } from "../middleware/cacheMiddleware.js";

import { SessionService } from "../services/sessionService.js";
import { COOKIE_NAMES, CookieManager } from "../config/cookies.js";
import { getSessionBySid } from "../services/sessionStore.js";

const router = express.Router();

// Lightweight HEAD endpoint for health probes (fast, no body)
router.head("/health", healthCache(), (req: any, res: any) => {
  res.status(200).end();
});

/**
 * Health check endpoint - public access
 * GET /api/v1/auth/health
 */
router.get("/health", healthCache(), async (req: any, res: any) => {
  try {
    const healthData: any = {
      status: "healthy",
      timestamp: new Date().toISOString(),
      version: process.env.API_VERSION || "1.0.0",
      environment: process.env.NODE_ENV || "development",
      services: {
        jwt: "operational",
        database: "operational",
        authentication: "operational",
      },
      metrics: {
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        timestamp: Date.now(),
      },
    };

    // JWT no longer used for browser auth; report as not_applicable
    healthData.services.jwt = "not_applicable";

    // Database health can be added if desired

    res.status(200).json({ success: true, data: healthData });
  } catch (error: any) {
    // eslint-disable-next-line no-console
    console.error("Health check failed:", error);
    res.status(503).json({
      success: false,
      error: "Service unavailable",
      data: {
        status: "unhealthy",
        timestamp: new Date().toISOString(),
        error: error.message,
      },
    });
  }
});

/**
 * Detailed authentication status - requires authentication
 * GET /api/v1/auth/status
 */
router.get("/status", authenticate, async (req: any, res: any) => {
  try {
    // Already authenticated by sid-based middleware; return user/session info
    const sid = req.cookies?.[COOKIE_NAMES.SID];
    const user = req.user || null;

    const statusData = {
      authenticated: true,
      user: user ? {
        id: user.id,
        username: user.username,
        role: user.role,
      } : null,
      session: {
        type: "sid",
        hasSid: Boolean(sid),
      },
      timestamp: new Date().toISOString(),
    };

    res.status(200).json({ success: true, data: statusData });
  } catch (error: any) {
    // eslint-disable-next-line no-console
    console.error("Authentication status check failed:", error);
    res.status(500).json({ success: false, error: "Failed to check authentication status", details: error.message });
  }
});

/**
 * Token validation endpoint - public access for debugging
 * POST /api/v1/auth/validate-token
 */
router.post("/validate-token", async (req: any, res: any) => {
  try {
    // Repurpose to validate session (sid) for debugging
    const sid = req.cookies?.[COOKIE_NAMES.SID];
    if (!sid) {
      return res.status(401).json({ success: false, error: "No session cookie (sid) present" });
    }
    const session = await getSessionBySid(String(sid));
    const response: any = {
      valid: Boolean(session && Date.now() < session.absoluteExpiresAt),
      timestamp: new Date().toISOString(),
      session: session ? {
        userId: session.userId,
        role: session.role,
        absoluteExpiresAt: new Date(session.absoluteExpiresAt).toISOString(),
      } : null,
    };
    res.status(200).json({ success: true, data: response });
  } catch (error: any) {
    // eslint-disable-next-line no-console
    console.error("Token validation failed:", error);
    res.status(500).json({ success: false, error: "Token validation failed", details: error.message });
  }
});

/**
 * Authentication diagnostics - requires authentication
 * GET /api/v1/auth/diagnostics
 */
router.get("/diagnostics", authenticate, async (req: any, res: any) => {
  try {
    const diagnostics = {
      timestamp: new Date().toISOString(),
      request: {
        headers: {
          authorization: !!req.headers.authorization,
          cookie: !!req.headers.cookie,
          userAgent: req.headers["user-agent"],
          origin: req.headers.origin,
          referer: req.headers.referer,
        },
        cookies: {
          sid: !!req.cookies?.[COOKIE_NAMES.SID],
          xsrf: !!req.cookies?.[COOKIE_NAMES.CSRF],
          csrf_sid: !!req.cookies?.[COOKIE_NAMES.CSRF_SESSION],
        },
        ip: (req.ip as string) || (req.connection as any).remoteAddress,
        method: req.method,
        url: req.originalUrl,
      },
      server: {
        environment: process.env.NODE_ENV,
        version: process.env.API_VERSION || "1.0.0",
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        jwt: {
          algorithm: "HS256",
          issuer: process.env.JWT_ISSUER || "sintesa-api",
          audience: process.env.JWT_AUDIENCE || "sintesa-client",
        },
      },
      user: {
        id: req.user?.id,
        username: req.user?.username,
        email: req.user?.email,
        authenticated: true,
      },
    };

    res.status(200).json({ success: true, data: diagnostics });
  } catch (error: any) {
    // eslint-disable-next-line no-console
    console.error("Diagnostics failed:", error);
    res.status(500).json({ success: false, error: "Failed to generate diagnostics", details: error.message });
  }
});

/**
 * Clear authentication data - requires authentication
 * POST /api/v1/auth/clear
 */
router.post("/clear", authenticate, async (req: any, res: any) => {
  try {
    // Clear auth cookies via CookieManager
    CookieManager.clearAuthCookies(res);
    res.status(200).json({ success: true, message: "Authentication cookies cleared" });
  } catch (error: any) {
    // eslint-disable-next-line no-console
    console.error("Clear authentication failed:", error);
    res.status(500).json({ success: false, error: "Failed to clear authentication data", details: error.message });
  }
});

export default router;

