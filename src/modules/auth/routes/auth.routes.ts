import express from "express";
import rateLimit from "express-rate-limit";
import {
  login,
  refreshToken,
  getMe,
  verifyToken,
  verifyAuthFast,
  validateSessionLight,
  invalidateUserSessions,
} from '../controllers/auth.controller.js';
import { logoutImproved } from '../../../controllers/auth.controller.improved.js';
import { authenticate, optionalAuthenticate, logoutAuthenticate } from '../../../middleware/auth.js';
import { internalOrJwtAuth } from '../middleware/internalAuth.middleware.js';
import { asyncHandler } from '../../../middleware/errorHandler.js';

import { noCache } from '../../../middleware/cacheMiddleware.js';
import { sessionCache, authCache } from '../../../services/redisCache.js';
import logger from '../../../config/logger.js';

const router = express.Router();

// Rate limiters for auth endpoints (relaxed in development)
const isProd = process.env.NODE_ENV === "production";
const noopLimiter: any = (_req: any, _res: any, next: any) => next();

const loginLimiter = isProd
  ? rateLimit({
      windowMs: 15 * 60 * 1000, // 15 minutes
      max: 10, // limit each IP to 10 login attempts per window
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        message: "Too many login attempts, please try again later",
        error: { code: "RATE_LIMIT_EXCEEDED" },
      },
    })
  : noopLimiter;

const refreshLimiter = isProd
  ? rateLimit({
      windowMs: 15 * 60 * 1000, // 15 minutes
      max: 60, // limit refresh attempts
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        message: "Too many token refresh attempts, please slow down",
        error: { code: "RATE_LIMIT_EXCEEDED" },
      },
    })
  : noopLimiter;

// Public routes
router.post("/login", noCache(), loginLimiter, asyncHandler(login));
router.post("/refresh-token", noCache(), refreshLimiter, asyncHandler(refreshToken));
// Alias for frontend compatibility: POST /api/auth/refresh
router.post("/refresh", noCache(), refreshLimiter, asyncHandler(refreshToken));
// Lightweight session validation for middleware (no DB session lookup)
router.get("/session/validate", noCache(), (req: any, res: any) => validateSessionLight(req, res));

// Logout route with special middleware that tries to get session info but doesn't fail
// Using improved logout with distributed locking and race condition fixes
router.post("/logout", noCache(), logoutAuthenticate, asyncHandler(logoutImproved));

// Protected routes
router.get("/me", noCache(), authenticate, asyncHandler(getMe));
router.get("/verify", noCache(), authenticate, asyncHandler(verifyToken));
// Fast auth verification with cache (no middleware auth required)
router.get("/verify-fast", noCache(), asyncHandler(verifyAuthFast));

// Admin route to invalidate all sessions for a user
// Allows both internal service calls (with signature) and regular JWT authentication
router.post("/invalidate-user-sessions/:userId", noCache(), internalOrJwtAuth, asyncHandler(invalidateUserSessions));

// Debug endpoint to help diagnose cookie issues (development only)
router.get("/debug-cookies", noCache(), async (req: any, res: any) => {
  try {
    logger.info('[Debug] Cookie debugging endpoint called');

    const debug = {
      request: {
        cookies: req.cookies || {},
        headers: {
          cookie: req.headers.cookie || 'none',
          'user-agent': req.headers['user-agent'] || 'none',
        },
        url: req.originalUrl,
        method: req.method
      },
      environment: {
        NODE_ENV: process.env.NODE_ENV,
        COOKIE_SECURE: process.env.COOKIE_SECURE,
        COOKIE_DOMAIN: process.env.COOKIE_DOMAIN,
        COOKIE_SAME_SITE: process.env.COOKIE_SAME_SITE,
        FRONTEND_URL: process.env.FRONTEND_URL
      },
      cache: {
        sessionKeys: 'available',
        authKeys: 'available'
      }
    };

    // Test setting a debug cookie
    res.cookie('debug-test', 'test-value', {
      httpOnly: false,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 1000 // 1 minute
    });

    // Try to clear all auth cookies (for testing)
    const { clearAllAuthCookies } = await import("../../../config/cookies.js");
    clearAllAuthCookies(res);

    return res.json({
      success: true,
      message: "Cookie debug information",
      data: debug,
      timestamp: new Date().toISOString()
    });

  } catch (error: any) {
    logger.error('[Debug] Cookie debugging failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

export default router;
