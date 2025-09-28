import express from 'express';
import { authenticate } from '../middleware/auth.js';
import { cacheCleanup, cacheStats } from '../middleware/cacheMiddleware.js';
import { dashboardCache } from '../services/redisCache.js';

const router = express.Router();

// Get cache statistics
router.get('/stats', authenticate, async (req, res) => {
  try {
    const stats = cacheCleanup.getStats();
    const redisStats = await dashboardCache.getStats();
    
    res.json({
      success: true,
      data: {
        middleware: stats,
        redis: redisStats,
        timestamp: new Date().toISOString()
      }
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Clear all caches
router.post('/clear', authenticate, async (req, res) => {
  try {
    await dashboardCache.flushAll();
    
    res.json({
      success: true,
      message: 'All caches cleared successfully'
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Get cache keys
router.get('/keys', authenticate, async (req, res) => {
  try {
    const keys = await dashboardCache.keys();
    
    res.json({
      success: true,
      data: {
        keys,
        count: keys.length
      }
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

export default router;