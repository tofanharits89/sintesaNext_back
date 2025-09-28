/**
 * Cache Debug Routes
 * Routes for cache inspection, health checks, and performance monitoring
 */

import { Router } from "express";
import { CacheDebugController } from "../controllers/cache-debug.controller.js";
import { authenticate } from "../middleware/auth.js";
import { requireRole } from "../middleware/authorize.js";

const router = Router();

// Apply authentication and admin role requirement to all debug routes
router.use(authenticate);
router.use(requireRole('admin', 'developer')); // Only admin and developer roles can access debug endpoints

/**
 * @route GET /api/debug/cache/stats
 * @desc Get comprehensive cache statistics
 * @access Admin/Developer
 */
router.get('/stats', CacheDebugController.getCacheStats);

/**
 * @route GET /api/debug/cache/audit
 * @desc Get cache audit trail with optional filtering
 * @query limit - Number of entries to return (default: 100)
 * @query operation - Filter by operation type (get, set, delete, invalidate, clear)
 * @query cacheType - Filter by cache type (session, auth, both)
 * @query userId - Filter by user ID
 * @query sessionId - Filter by session ID
 * @query success - Filter by success status (true/false)
 * @query since - Filter by timestamp (ISO string)
 * @access Admin/Developer
 */
router.get('/audit', CacheDebugController.getCacheAuditTrail);

/**
 * @route GET /api/debug/cache/health
 * @desc Get cache health report with status and recommendations
 * @access Admin/Developer
 */
router.get('/health', CacheDebugController.getCacheHealthReport);

/**
 * @route GET /api/debug/cache/performance
 * @desc Get cache performance trends over time
 * @query hours - Number of hours to look back (default: 1)
 * @access Admin/Developer
 */
router.get('/performance', CacheDebugController.getCachePerformanceTrends);

/**
 * @route GET /api/debug/cache/inspect/:keyType/:keyValue
 * @desc Inspect specific cache key
 * @param keyType - Type of key (token, refresh, user)
 * @param keyValue - Value of the key to inspect
 * @access Admin/Developer
 */
router.get('/inspect/:keyType/:keyValue', CacheDebugController.inspectCacheKey);

/**
 * @route POST /api/debug/cache/reset-metrics
 * @desc Reset cache performance metrics
 * @access Admin/Developer
 */
router.post('/reset-metrics', CacheDebugController.resetCacheMetrics);

/**
 * @route POST /api/debug/cache/clear-all
 * @desc Clear all caches (emergency use only)
 * @access Admin/Developer
 */
router.post('/clear-all', CacheDebugController.clearAllCaches);

/**
 * @route POST /api/debug/cache/monitoring/start
 * @desc Start cache monitoring
 * @body interval - Monitoring interval in milliseconds (default: 30000)
 * @access Admin/Developer
 */
router.post('/monitoring/start', CacheDebugController.startMonitoring);

/**
 * @route POST /api/debug/cache/monitoring/stop
 * @desc Stop cache monitoring
 * @access Admin/Developer
 */
router.post('/monitoring/stop', CacheDebugController.stopMonitoring);

/**
 * @route GET /api/debug/cache/monitoring/status
 * @desc Get monitoring status, alerts, and report
 * @access Admin/Developer
 */
router.get('/monitoring/status', CacheDebugController.getMonitoringStatus);

/**
 * @route GET /api/debug/cache/monitoring/alerts
 * @desc Get monitoring alerts with filtering
 * @query limit - Number of alerts to return (default: 50)
 * @query type - Filter by alert type
 * @query severity - Filter by alert severity
 * @query since - Filter by timestamp (ISO string)
 * @access Admin/Developer
 */
router.get('/monitoring/alerts', CacheDebugController.getMonitoringAlerts);

/**
 * @route POST /api/debug/cache/monitoring/clear-alerts
 * @desc Clear all monitoring alerts
 * @access Admin/Developer
 */
router.post('/monitoring/clear-alerts', CacheDebugController.clearMonitoringAlerts);

export default router;