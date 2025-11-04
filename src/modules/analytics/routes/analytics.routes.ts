import express from "express";
import {
  getWeeklyLoginStats,
  getLoginHistory,
  recordMenuUsage,
  getTopMenuUsage,
} from '../controllers/analytics.controller.js';
import { authenticate } from '../../../middleware/auth.js';
import { requireRoleHierarchy } from '../../../middleware/auth.js';

const router = express.Router();

/**
 * @route GET /api/analytics/login-stats/weekly
 * @desc Get weekly login statistics
 * @access Private (co_admin and super_admin - hierarchical)
 */
router.get(
  "/login-stats/weekly",
  authenticate,
  requireRoleHierarchy("co_admin"),
  getWeeklyLoginStats,
);

/**
 * @route POST /api/analytics/menu-usage
 * @desc Record a menu usage event
 * @access Private (any authenticated)
 */
router.post("/menu-usage", authenticate, recordMenuUsage);

/**
 * @route GET /api/analytics/menu-usage/top
 * @desc Get top menu usage for a month
 * @access Private (co_admin and super_admin - hierarchical)
 */
router.get(
  "/menu-usage/top",
  authenticate,
  requireRoleHierarchy("co_admin"),
  getTopMenuUsage,
);

/**
 * @route GET /api/analytics/login-history
 * @desc Get detailed login history with pagination
 * @access Private (co_admin and super_admin - hierarchical)
 */
router.get("/login-history", authenticate, requireRoleHierarchy("co_admin"), getLoginHistory);

export default router;

