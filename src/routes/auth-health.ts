/**
 * Authentication Health Check Endpoint (TypeScript)
 *
 * Provides health status and diagnostics for authentication system
 */

import express from "express";
import jwt from "jsonwebtoken";
import { authenticate } from "../middleware/auth.js";
import { validateAccessToken } from "../utils/jwt.js";
import { healthCache } from "../middleware/cacheMiddleware.js";

import { SessionService } from "../services/sessionService.js";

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

    // Test JWT functionality
    try {
      const testPayload = { test: true, iat: Math.floor(Date.now() / 1000) };
      const secret = process.env.JWT_SECRET || "";
      const testToken = jwt.sign(testPayload, secret, { expiresIn: "1m" });
      jwt.verify(testToken, secret);
      healthData.services.jwt = "operational";
    } catch (jwtError) {
      // eslint-disable-next-line no-console
      console.error("JWT health check failed:", jwtError);
      healthData.services.jwt = "degraded";
      healthData.status = "degraded";
    }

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
    const token =
      req.headers.authorization?.replace("Bearer ", "") ||
      req.cookies?.accessToken ||
      req.cookies?.access_token ||
      req.cookies?.authToken ||
      req.cookies?.auth_token ||
      req.cookies?.token;

    if (!token) {
      return res.status(401).json({ success: false, error: "No authentication token provided" });
    }

    // Verify quickly and then confirm via session service with device fingerprint to avoid stale claims
    const quickValidation = await validateAccessToken(token);
    if (!quickValidation.valid) {
      return res.status(401).json({ 
        success: false, 
        error: "Invalid authentication token",
        details: quickValidation.error,
        errorType: quickValidation.errorType
      });
    }

    const device = { fingerprint: undefined, userAgent: req.headers['user-agent'] || '' };
    const authResult = await SessionService.verifyAuthToken(token, { deviceFingerprint: device.fingerprint });
    if (!authResult?.valid) {
      return res.status(401).json({ success: false, error: "Session invalid or expired" });
    }

    const decoded: any = jwt.decode(token, { complete: true });
    const payload = decoded?.payload || {};

    const statusData = {
      authenticated: true,
      user: {
        id: payload.userId,
        username: payload.username,
        role: payload.role,
      },
      token: {
        type: "Bearer",
        algorithm: decoded?.header?.alg,
        expiresAt: payload.exp ? new Date(payload.exp * 1000).toISOString() : undefined,
        timeToExpiry: payload.exp ? Math.max(0, payload.exp * 1000 - Date.now()) : undefined,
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
    const { token } = req.body || {};
    if (!token) {
      return res.status(400).json({ success: false, error: "Token is required" });
    }

    const validation = await validateAccessToken(token);
    const response: any = { valid: validation.valid, timestamp: new Date().toISOString() };

    if (validation.valid) {
      const decoded: any = jwt.decode(token, { complete: true });
      const payload = decoded.payload || {};
      response.token = {
        algorithm: decoded.header?.alg,
        type: decoded.header?.typ,
        issuedAt: payload.iat ? new Date(payload.iat * 1000).toISOString() : undefined,
        expiresAt: payload.exp ? new Date(payload.exp * 1000).toISOString() : undefined,
        timeToExpiry: payload.exp ? payload.exp * 1000 - Date.now() : undefined,
        issuer: payload.iss,
        audience: payload.aud,
        userId: payload.userId,
        username: payload.username,
      };
    } else {
      response.error = validation.error;
      response.errorType = validation.errorType;
    }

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
          accessToken: !!req.cookies?.accessToken,
          access_token: !!req.cookies?.access_token,
          authToken: !!req.cookies?.authToken,
          auth_token: !!req.cookies?.auth_token,
          token: !!req.cookies?.token,
          refreshToken: !!req.cookies?.refreshToken,
          refresh_token: !!req.cookies?.refresh_token,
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
    // Clear all authentication cookies
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      path: "/",
    } as const;

    const cookieNames = [
      "accessToken",
      "access_token",
      "authToken",
      "auth_token",
      "token",
      "refreshToken",
      "refresh_token",
    ];

    cookieNames.forEach((cookieName) => {
      res.clearCookie(cookieName, cookieOptions as any);
    });

    res.status(200).json({
      success: true,
      message: "Authentication data cleared successfully",
      data: { clearedCookies: cookieNames, timestamp: new Date().toISOString() },
    });
  } catch (error: any) {
    // eslint-disable-next-line no-console
    console.error("Clear authentication failed:", error);
    res.status(500).json({ success: false, error: "Failed to clear authentication data", details: error.message });
  }
});

export default router;

