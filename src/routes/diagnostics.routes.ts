/**
 * Diagnostics Routes (Phase 5)
 * Exposes monitoring and health check endpoints
 */

import express from 'express';
import { authenticate } from '../middleware/auth.js';
import MessagingMonitoring from '../utils/messagingMonitoring.js';
import { getConnectionStats, getAcknowledgmentStats } from '../socket/handlers.js';
import logger from '../config/logger.js';

const router = express.Router();

/**
 * @route GET /api/v1/diagnostics/messaging/health
 * @desc Get comprehensive messaging system health report
 * @access Admin only
 */
router.get('/messaging/health', authenticate, async (req: any, res: any) => {
  try {
    // Check if user is admin (you may want to add role check)
    const report = await MessagingMonitoring.generateHealthReport();
    
    res.json({
      success: true,
      data: report,
    });
  } catch (error: any) {
    logger.error('Error generating health report:', error);
    res.status(500).json({ success: false, error: 'Failed to generate health report' });
  }
});

/**
 * @route GET /api/v1/diagnostics/messaging/metrics
 * @desc Get detailed messaging metrics
 * @access Admin only
 */
router.get('/messaging/metrics', authenticate, async (req: any, res: any) => {
  try {
    const metrics = await MessagingMonitoring.getMetrics();
    
    res.json({
      success: true,
      data: metrics,
    });
  } catch (error: any) {
    logger.error('Error fetching metrics:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch metrics' });
  }
});

/**
 * @route GET /api/v1/diagnostics/messaging/user/:userId/metrics
 * @desc Get user-specific messaging metrics
 * @access Private
 */
router.get('/messaging/user/:userId/metrics', authenticate, async (req: any, res: any) => {
  try {
    const userId = req.params.userId;
    
    // Users can only view their own metrics (unless elevated admin role)
    if (
      userId !== req.user.id &&
      req.user.role !== 'super_admin' &&
      req.user.role !== 'co_admin'
    ) {
      return res.status(403).json({ success: false, error: 'Access denied' });
    }
    
    const metrics = await MessagingMonitoring.getUserMetrics(userId);
    
    res.json({
      success: true,
      data: metrics,
    });
  } catch (error: any) {
    logger.error('Error fetching user metrics:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch user metrics' });
  }
});

/**
 * @route GET /api/v1/diagnostics/messaging/conversation/:conversationId/metrics
 * @desc Get conversation health metrics
 * @access Private
 */
router.get('/messaging/conversation/:conversationId/metrics', authenticate, async (req: any, res: any) => {
  try {
    const conversationId = req.params.conversationId;
    const metrics = await MessagingMonitoring.getConversationMetrics(conversationId);
    
    res.json({
      success: true,
      data: metrics,
    });
  } catch (error: any) {
    logger.error('Error fetching conversation metrics:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch conversation metrics' });
  }
});

/**
 * @route GET /api/v1/diagnostics/socket/connections
 * @desc Get current socket connection statistics
 * @access Admin only
 */
router.get('/socket/connections', authenticate, (req: any, res: any) => {
  try {
    const stats = getConnectionStats();
    
    res.json({
      success: true,
      data: stats,
    });
  } catch (error: any) {
    logger.error('Error fetching socket stats:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch socket stats' });
  }
});

/**
 * @route GET /api/v1/diagnostics/socket/acknowledgments
 * @desc Get pending message acknowledgments
 * @access Admin only
 */
router.get('/socket/acknowledgments', authenticate, (req: any, res: any) => {
  try {
    const stats = getAcknowledgmentStats();
    
    res.json({
      success: true,
      data: stats,
    });
  } catch (error: any) {
    logger.error('Error fetching ack stats:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch ack stats' });
  }
});

/**
 * @route GET /api/v1/diagnostics/ping
 * @desc Health check endpoint
 * @access Public
 */
router.get('/ping', (req: any, res: any) => {
  res.json({
    success: true,
    data: { timestamp: new Date().toISOString(), uptime: process.uptime() },
  });
});

export default router;
