import express from 'express';
import { getWeeklyLoginStats, getLoginHistory } from '../controllers/analyticsController.js';
import { authenticate } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorize.js';

const router = express.Router();

/**
 * @route GET /api/analytics/login-stats/weekly
 * @desc Get weekly login statistics
 * @access Private (super_admin, co_admin only)
 */
router.get('/login-stats/weekly', 
  authenticate, 
  requireRole('super_admin', 'co_admin'), 
  getWeeklyLoginStats
);

/**
 * @route GET /api/analytics/login-history
 * @desc Get detailed login history with pagination
 * @access Private (super_admin, co_admin only)
 */
router.get('/login-history', 
  authenticate, 
  requireRole('super_admin', 'co_admin'), 
  getLoginHistory
);

export default router;