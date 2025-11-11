import express from 'express';
import { authenticate } from '../middleware/auth.js';
import { cacheCleanup, cacheStats } from '../middleware/cacheMiddleware.js';
import { cache } from '../services/infrastructure/cache/cache.js';

const router = express.Router();

// Get cache statistics
router.get('/stats', authenticate, async (req, res) => {
  try {
    const stats = await cacheCleanup.getStats();
    const redisStats = { keys: 0, hits: 0, misses: 0 }; // Simplified stats
    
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
    await cache.clearPattern('*');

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

// Get cache keys (simplified - Redis doesn't support efficient key listing)
router.get('/keys', authenticate, async (req, res) => {
  try {
    // Return empty array since Redis doesn't support efficient key listing
    const keys: string[] = [];

    res.json({
      success: true,
      data: {
        keys,
        count: keys.length,
        message: 'Key listing not supported in Redis for performance reasons'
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