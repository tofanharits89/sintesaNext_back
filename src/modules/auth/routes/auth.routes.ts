/**
 * Simplified Authentication Routes
 * Clean routes using new HTTP-only cookie system
 */

import { Router } from "express";
import { login } from "../controllers/login.controller.js";
import { logout } from "../controllers/session.controller.js";
import { getMe, validateSession } from "../controllers/user.controller.js";
import { getCSRFToken } from "../controllers/csrf.controller.js";
import { getCaptcha } from "../controllers/captcha.controller.js";
import { authenticate, requireAdmin } from "../../../middleware/auth.js";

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
