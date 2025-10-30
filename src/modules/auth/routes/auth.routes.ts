/**
 * Unified Authentication Routes
 * Single session endpoint replaces multiple auth calls
 */

import { Router } from "express";
import { login } from "../controllers/login.controller.js";
import { logout, getSession, validateSession } from "../controllers/session.controller.js";
import { getCSRFToken } from "../controllers/csrf.controller.js";
import { getCaptcha } from "../controllers/captcha.controller.js";
import { requireAdmin } from "../../../middleware/auth.js";

const router = Router();

// Rate limiting handled centrally in app.ts (Redis-backed)

/**
 * POST /api/v1/auth/login
 * Login with username and password
 * Sets single HTTP-only session cookie
 */
router.post("/login", login);

/**
 * POST /api/v1/auth/logout
 * Logout user and clear HTTP-only cookies
 */
router.post("/logout", logout);

// Refresh endpoint removed in single-session model

/**
 * GET /api/v1/auth/session
 * Unified endpoint: Get session and user data in one call
 * Returns both validation status and user information
 * No authentication middleware needed - validates cookie internally
 */
router.get("/session", getSession);

/**
 * GET /api/v1/auth/validate
 * Validate session only (no user data)
 * Simplified endpoint for middleware and quick checks
 */
router.get("/validate", validateSession);

/**
 * GET /api/v1/auth/csrf
 * Get CSRF token for forms
 * No authentication required (used before login)
 */
router.get("/csrf", getCSRFToken);

/**
 * GET /api/v1/auth/captcha
 * Issue a short-lived captcha code bound to CSRF session
 */
router.get("/captcha", getCaptcha);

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

// Debug endpoints removed in simplified model

export default router;
