/**
 * Health Check API Routes
 * Provides endpoints for system health monitoring and diagnostics
 */

import express, { Request, Response } from 'express';
import { authenticate } from '../middleware/auth.js';
import logger from '../config/logger.js';
import Redis from 'ioredis';

// Extend Request interface to include user property
interface AuthenticatedRequest extends Request {
  user: {
    id: string;
    role: string;
  };
}

const router = express.Router();

/**
 * Basic health check endpoint
 * GET /api/v1/health
 */
router.get('/', (req: Request, res: Response) => {
  try {
    const healthData = {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      version: process.env.npm_package_version || '1.0.0',
      environment: process.env.NODE_ENV || 'development'
    };

    res.json({
      success: true,
      data: healthData
    });
  } catch (error: any) {
    logger.error('Health check failed:', error);
    res.status(500).json({
      success: false,
      message: 'Health check failed',
      error: error.message
    });
  }
});

/**
 * Detailed health check with authentication
 * GET /api/v1/health/detailed
 */
router.get('/detailed', authenticate, (req: Request, res: Response) => {
  try {
    const user = (req as any as AuthenticatedRequest).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }
    const memoryUsage = process.memoryUsage();
    const cpuUsage = process.cpuUsage();
    
    const healthData = {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      version: process.env.npm_package_version || '1.0.0',
      environment: process.env.NODE_ENV || 'development',
      system: {
        memory: {
          rss: Math.round(memoryUsage.rss / 1024 / 1024), // MB
          heapTotal: Math.round(memoryUsage.heapTotal / 1024 / 1024), // MB
          heapUsed: Math.round(memoryUsage.heapUsed / 1024 / 1024), // MB
          external: Math.round(memoryUsage.external / 1024 / 1024) // MB
        },
        cpu: {
          user: cpuUsage.user,
          system: cpuUsage.system
        },
        platform: process.platform,
        arch: process.arch,
        nodeVersion: process.version
      }
    };

    logger.info(`Detailed health check requested by user ${user.id}`);

    res.json({
      success: true,
      data: healthData
    });
  } catch (error: any) {
    logger.error('Detailed health check failed:', error);
    res.status(500).json({
      success: false,
      message: 'Detailed health check failed',
      error: error.message
    });
  }
});

/**
 * Database health check
 * GET /api/v1/health/database
 */
router.get('/database', authenticate, async (req: Request, res: Response) => {
  try {
    const user = (req as any as AuthenticatedRequest).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }
    // Import sequelize instances dynamically to avoid circular dependencies
    const { default: sequelize } = await import('../config/sequelize.js');
    const { default: sequelizeTKD25 } = await import('../config/sequelizeTKD25.js');
    const { default: sequelizeMonev2025 } = await import('../config/sequelizeMonev2025.js');

    const databases = [
      { name: 'main', instance: sequelize },
      { name: 'tkd25', instance: sequelizeTKD25 },
      { name: 'monev2025', instance: sequelizeMonev2025 }
    ];

    const dbHealth = await Promise.all(
      databases.map(async (db) => {
        try {
          await db.instance.authenticate();
          return {
            name: db.name,
            status: 'connected',
            responseTime: Date.now() // Simple timestamp for now
          };
        } catch (error: any) {
          return {
            name: db.name,
            status: 'disconnected',
            error: error.message
          };
        }
      })
    );

    const allHealthy = dbHealth.every(db => db.status === 'connected');
    const overallStatus = allHealthy ? 'healthy' : 'degraded';

    logger.info(`Database health check requested by user ${user.id}`, {
      overallStatus,
      databases: dbHealth.map(db => ({ name: db.name, status: db.status }))
    });

    res.json({
      success: true,
      data: {
        status: overallStatus,
        databases: dbHealth,
        timestamp: new Date().toISOString()
      }
    });
  } catch (error: any) {
    logger.error('Database health check failed:', error);
    res.status(500).json({
      success: false,
      message: 'Database health check failed',
      error: error.message
    });
  }
});

/**
 * Redis health check
 * GET /api/v1/health/redis
 */
router.get('/redis', authenticate, async (req: Request, res: Response) => {
  let redisClient;
  
  try {
    // Create a temporary Redis client for health check
    redisClient = new (Redis as any)(process.env.REDIS_URL || 'redis://localhost:6379');

    redisClient.on('error', (err: any) => {
      logger.error('Redis health check client error:', err);
    });
    
    // Test basic Redis operations
    const testKey = `health_check_${Date.now()}`;
    await redisClient.set(testKey, 'test_value', 'EX', 10); // Expire in 10 seconds
    const testValue = await redisClient.get(testKey);
    await redisClient.del(testKey);

    const redisInfo = await redisClient.info();
    const redisMemory = await redisClient.info('memory');
    
    // Parse some basic info
    const uptimeMatch = redisInfo.match(/uptime_in_seconds:(\d+)/);
    const uptime = uptimeMatch ? parseInt(uptimeMatch[1]) : 0;
    
    const memoryMatch = redisMemory.match(/used_memory_human:([^\r\n]+)/);
    const memoryUsed = memoryMatch ? memoryMatch[1].trim() : 'unknown';

    const user = (req as any as AuthenticatedRequest).user;
    logger.info(`Redis health check requested by user ${user?.id}`);

    res.json({
      success: true,
      data: {
        status: testValue === 'test_value' ? 'healthy' : 'degraded',
        uptime,
        memoryUsed,
        timestamp: new Date().toISOString()
      }
    });
  } catch (error: any) {
    logger.error('Redis health check failed:', error);
    res.status(500).json({
      success: false,
      message: 'Redis health check failed',
      error: error.message
    });
  } finally {
    if (redisClient) {
      try {
        await redisClient.quit();
      } catch (err) {
        logger.error('Error closing Redis health check client:', err);
      }
    }
  }
});

/**
 * Comprehensive system health check
 * GET /api/v1/health/system
 */
router.get('/system', authenticate, async (req: Request, res: Response) => {
  try {
    const user = (req as any as AuthenticatedRequest).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }
    const startTime = Date.now();
    
    // Get basic system info
    const memoryUsage = process.memoryUsage();
    const cpuUsage = process.cpuUsage();
    
    // Check database connections
    const { default: sequelize } = await import('../config/sequelize.js');
    const { default: sequelizeTKD25 } = await import('../config/sequelizeTKD25.js');
    const { default: sequelizeMonev2025 } = await import('../config/sequelizeMonev2025.js');

    const dbChecks = await Promise.allSettled([
      sequelize.authenticate(),
      sequelizeTKD25.authenticate(),
      sequelizeMonev2025.authenticate()
    ]);

    const dbStatus = dbChecks.every(result => result.status === 'fulfilled') ? 'healthy' : 'degraded';
    
    // Check Redis (simplified)
    let redisStatus = 'unknown';
    try {
      const redisClient = new (Redis as any)(process.env.REDIS_URL || 'redis://localhost:6379');
      await redisClient.ping();
      await redisClient.quit();
      redisStatus = 'healthy';
    } catch (error) {
      redisStatus = 'degraded';
    }

    const responseTime = Date.now() - startTime;
    const overallStatus = (dbStatus === 'healthy' && redisStatus === 'healthy') ? 'healthy' : 'degraded';

    const systemHealth = {
      status: overallStatus,
      responseTime,
      timestamp: new Date().toISOString(),
      components: {
        database: {
          status: dbStatus,
          connections: {
            main: dbChecks[0].status === 'fulfilled' ? 'connected' : 'disconnected',
            tkd25: dbChecks[1].status === 'fulfilled' ? 'connected' : 'disconnected',
            monev2025: dbChecks[2].status === 'fulfilled' ? 'connected' : 'disconnected'
          }
        },
        redis: {
          status: redisStatus
        },
        system: {
          uptime: process.uptime(),
          memory: {
            used: Math.round(memoryUsage.heapUsed / 1024 / 1024), // MB
            total: Math.round(memoryUsage.heapTotal / 1024 / 1024) // MB
          },
          cpu: {
            user: cpuUsage.user,
            system: cpuUsage.system
          }
        }
      }
    };

    logger.info(`System health check requested by user ${user.id}`, {
      status: overallStatus,
      responseTime
    });

    res.json({
      success: true,
      data: systemHealth
    });
  } catch (error: any) {
    logger.error('System health check failed:', error);
    res.status(500).json({
      success: false,
      message: 'System health check failed',
      error: error.message
    });
  }
});

export default router;