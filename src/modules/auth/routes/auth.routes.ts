/**
 * Simplified Authentication Routes
 * Clean routes using new HTTP-only cookie system
 */

import { Router } from "express";
import { login } from "../controllers/login.controller.js";
import { logout, refreshToken } from "../controllers/session.controller.js";
import { getMe, validateSession } from "../controllers/user.controller.js";
import { getCSRFToken } from "../controllers/csrf.controller.js";
import { debugSessionState } from "../controllers/debug.controller.js";
import { authenticate, logoutAuthenticate, requireAdmin } from "../../../middleware/auth.js";
import rateLimit from "express-rate-limit";

const router = Router();

// Rate limiting for sensitive endpoints
const loginRateLimit = rateLimit({
  windowMs: process.env.NODE_ENV === 'production' ? 15 * 60 * 1000 : 60 * 1000, // 15 min in prod, 1 min in dev
  max: process.env.NODE_ENV === 'production' ? 5 : 100, // 5 attempts in prod, 100 in dev
  message: "Too many login attempts, please try again later",
  standardHeaders: true,
  legacyHeaders: false,
});

const refreshRateLimit = rateLimit({
  windowMs: process.env.NODE_ENV === 'production' ? 15 * 60 * 1000 : 60 * 1000, // 15 min in prod, 1 min in dev
  max: process.env.NODE_ENV === 'production' ? 10 : 200, // 10 refreshes in prod, 200 in dev
  message: "Too many refresh attempts, please try again later",
  standardHeaders: true,
  legacyHeaders: false,
});

const logoutRateLimit = rateLimit({
  windowMs: process.env.NODE_ENV === 'production' ? 15 * 60 * 1000 : 60 * 1000, // 15 min in prod, 1 min in dev
  max: process.env.NODE_ENV === 'production' ? 20 : 300, // 20 logout in prod, 300 in dev
  message: "Too many logout attempts, please try again later",
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * POST /api/v1/auth/login
 * Login with username and password
 * Sets HTTP-only cookies with access and refresh tokens
 */
router.post("/login", loginRateLimit, login);

/**
 * POST /api/v1/auth/logout
 * Logout user and clear HTTP-only cookies
 */
router.post("/logout", logoutRateLimit, logoutAuthenticate, logout);

/**
 * POST /api/v1/auth/refresh
 * Refresh access token using valid refresh token
 */
router.post("/refresh", refreshRateLimit, refreshToken);

/**
 * GET /api/v1/auth/me
 * Get current user information
 * Requires valid access token
 */
router.get("/me", authenticate, getMe);

/**
 * GET /api/v1/auth/validate
 * Validate current session
 * Requires valid access token
 */
router.get("/validate", authenticate, validateSession);

/**
 * GET /api/v1/auth/csrf
 * Get CSRF token for forms
 * No authentication required (used before login)
 */
router.get("/csrf", getCSRFToken);

/**
 * POST /api/v1/auth/test
 * Test endpoint for authentication
 * Requires admin role
 */
router.post("/test", requireAdmin, (req, res) => {
  res.json({
    success: true,
    message: "Admin access confirmed",
    user: (req as any).user,
  });
});

/**
 * GET /api/v1/auth/debug/session-state?userId=xxx
 * Debug endpoint to compare Redis vs DB session state
 * Admin only - helps diagnose session issues
 */
router.get("/debug/session-state", requireAdmin, debugSessionState);

export default router;