import express from "express";
import {
  getWeeklyLoginStats,
  getLoginHistory,
  recordMenuUsage,
  getTopMenuUsage,
} from '../controllers/analytics.controller.js';
import { authenticate, requireRole } from '../../../middleware/auth.js';

const router = express.Router();

/**
 * @route GET /api/analytics/login-stats/weekly
 * @desc Get weekly login statistics
 * @access Private (requires analytics viewStats permission)
 */
router.get(
  "/login-stats/weekly",
  authenticate,
  requireRole("analytics", "viewStats"),
  getWeeklyLoginStats,
);

/**
 * @route POST /api/analytics/menu-usage
 * @desc Record a menu usage event
 * @access Private (requires analytics recordUsage permission)
 */
router.post("/menu-usage", authenticate, requireRole("analytics", "recordUsage"), recordMenuUsage);

/**
 * @route GET /api/analytics/menu-usage/top
 * @desc Get top menu usage for a month
 * @access Private (requires analytics viewStats permission)
 */
router.get(
  "/menu-usage/top",
  authenticate,
  requireRole("analytics", "viewStats"),
  getTopMenuUsage,
);

/**
 * @route GET /api/analytics/login-history
 * @desc Get detailed login history with pagination
 * @access Private (requires analytics viewHistory permission)
 */
router.get("/login-history", authenticate, requireRole("analytics", "viewHistory"), getLoginHistory);

export default router;

