import express from "express";
import rateLimit from "express-rate-limit";
import {
  login,
  logout,
  refreshToken,
  getMe,
  verifyToken,
  verifyAuthFast,
  validateSessionLight,
} from "../controllers/auth.controller.js";
import { authenticate, optionalAuthenticate, logoutAuthenticate } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";

import { noCache } from "../middleware/cacheMiddleware.js";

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
router.post("/logout", noCache(), logoutAuthenticate, asyncHandler(logout));

// Protected routes
router.get("/me", noCache(), authenticate, asyncHandler(getMe));
router.get("/verify", noCache(), authenticate, asyncHandler(verifyToken));
// Fast auth verification with cache (no middleware auth required)
router.get("/verify-fast", noCache(), asyncHandler(verifyAuthFast));

export default router;
