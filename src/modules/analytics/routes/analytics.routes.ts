import express from "express";
import {
  getWeeklyLoginStats,
  getLoginHistory,
  recordMenuUsage,
  getTopMenuUsage,
} from '../controllers/analytics.controller.js';
import { authenticate } from '../../../middleware/auth.js';
import { authorize } from '../../../middleware/authorize.js';

const router = express.Router();

/**
 * @route GET /api/analytics/login-stats/weekly
 * @desc Get weekly login statistics
 * @access Private (requires analytics viewStats permission)
 */
router.get(
  "/login-stats/weekly",
  authenticate,
  authorize("analytics", "viewStats"),
  getWeeklyLoginStats,
);

/**
 * @route POST /api/analytics/menu-usage
 * @desc Record a menu usage event
 * @access Private (requires analytics recordUsage permission)
 */
router.post("/menu-usage", authenticate, authorize("analytics", "recordUsage"), recordMenuUsage);

/**
 * @route GET /api/analytics/menu-usage/top
 * @desc Get top menu usage for a month
 * @access Private (requires analytics viewStats permission)
 */
router.get(
  "/menu-usage/top",
  authenticate,
  authorize("analytics", "viewStats"),
  getTopMenuUsage,
);

/**
 * @route GET /api/analytics/login-history
 * @desc Get detailed login history with pagination
 * @access Private (requires analytics viewHistory permission)
 */
router.get("/login-history", authenticate, authorize("analytics", "viewHistory"), getLoginHistory);

export default router;

