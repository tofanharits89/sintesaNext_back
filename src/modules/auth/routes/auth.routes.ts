/**
 * Simplified Authentication Routes
 * Clean routes using new HTTP-only cookie system
 */

import { Router } from "express";
import {
  login,
  logout,
  refreshToken,
  getMe,
  validateSession,
  getCSRFToken,
} from "../controllers/auth.controller.js";
import { authenticate, logoutAuthenticate, requireAdmin } from "../../../middleware/auth.js";
import rateLimit from "express-rate-limit";

const router = Router();

// Rate limiting for sensitive endpoints
const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 attempts per window
  message: "Too many login attempts, please try again later",
  standardHeaders: true,
  legacyHeaders: false,
});

const refreshRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 refreshes per window
  message: "Too many refresh attempts, please try again later",
  standardHeaders: true,
  legacyHeaders: false,
});

const logoutRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // 20 logout attempts per window (generous but prevents abuse)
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

export default router;