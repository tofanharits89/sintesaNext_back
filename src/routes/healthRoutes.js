/**
 * Health check routes for Phase 1 implementation
 */

import express from 'express';
import { rateLimiter } from '../services/rateLimitService.js';
import mysql from 'mysql2/promise';

const router = express.Router();

/**
 * @route GET /api/v1/health/phase1
 * @desc Check Phase 1 implementation health
 * @access Public
 */
router.get('/phase1', async (req, res) => {
  const health = {
    timestamp: new Date().toISOString(),
    status: 'healthy',
    services: {},
    errors: []
  };

  try {
    // Test Redis connection
    try {
      await rateLimiter.redis.ping();
      health.services.redis = { status: 'healthy', latency: 'low' };
    } catch (error) {
      health.services.redis = { status: 'unhealthy', error: error.message };
      health.errors.push('Redis connection failed');
      health.status = 'degraded';
    }

    // Test Database connection and schema
    try {
      const connection = await mysql.createConnection({
        host: process.env.DB_HOST || 'localhost',
        port: process.env.DB_PORT || 3399,
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'v3_next'
      });

      // Check if new columns exist
      const [columns] = await connection.execute(`
        SELECT COLUMN_NAME 
        FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'messages' 
        AND COLUMN_NAME IN ('sequence', 'message_hash', 'client_timestamp')
      `, [process.env.DB_NAME || 'v3_next']);

      const columnNames = columns.map(col => col.COLUMN_NAME);
      const requiredColumns = ['sequence', 'message_hash', 'client_timestamp'];
      const missingColumns = requiredColumns.filter(col => !columnNames.includes(col));

      if (missingColumns.length === 0) {
        health.services.database = { 
          status: 'healthy', 
          schema: 'updated',
          columns: columnNames 
        };
      } else {
        health.services.database = { 
          status: 'unhealthy', 
          schema: 'outdated',
          missingColumns 
        };
        health.errors.push(`Missing database columns: ${missingColumns.join(', ')}`);
        health.status = 'unhealthy';
      }

      await connection.end();
    } catch (error) {
      health.services.database = { status: 'unhealthy', error: error.message };
      health.errors.push('Database connection failed');
      health.status = 'unhealthy';
    }

    // Test Rate Limiting Service
    try {
      const testUserId = 'health-check-user';
      const rateLimit = await rateLimiter.checkMessageRateLimit(testUserId);
      
      if (rateLimit.allowed !== undefined) {
        health.services.rateLimiting = { 
          status: 'healthy',
          limits: {
            current: rateLimit.current || 0,
            max: rateLimit.limit || 30
          }
        };
      } else {
        health.services.rateLimiting = { status: 'unhealthy', error: 'Invalid response' };
        health.errors.push('Rate limiting service malfunction');
        health.status = 'degraded';
      }
    } catch (error) {
      health.services.rateLimiting = { status: 'unhealthy', error: error.message };
      health.errors.push('Rate limiting service failed');
      health.status = 'degraded';
    }

    // Test Environment Variables
    const requiredEnvVars = [
      'REDIS_URL',
      'MESSAGING_SLOW_MS',
      'RATE_LIMIT_MESSAGES_PER_MINUTE',
      'SPAM_DETECTION_ENABLED'
    ];

    const missingEnvVars = requiredEnvVars.filter(envVar => !process.env[envVar]);
    
    if (missingEnvVars.length === 0) {
      health.services.environment = { 
        status: 'healthy',
        variables: requiredEnvVars.reduce((acc, envVar) => {
          acc[envVar] = process.env[envVar];
          return acc;
        }, {})
      };
    } else {
      health.services.environment = { 
        status: 'unhealthy', 
        missingVariables: missingEnvVars 
      };
      health.errors.push(`Missing environment variables: ${missingEnvVars.join(', ')}`);
      health.status = 'degraded';
    }

    // Overall status
    const statusCode = health.status === 'healthy' ? 200 : 
                      health.status === 'degraded' ? 206 : 500;

    res.status(statusCode).json({
      success: health.status !== 'unhealthy',
      data: health
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Health check failed',
      details: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

/**
 * @route GET /api/v1/health/redis
 * @desc Check Redis connection specifically
 * @access Public
 */
router.get('/redis', async (req, res) => {
  try {
    const start = Date.now();
    await rateLimiter.redis.ping();
    const latency = Date.now() - start;

    // Get Redis info
    const info = await rateLimiter.redis.info('memory');
    const memoryInfo = info.split('\r\n').reduce((acc, line) => {
      const [key, value] = line.split(':');
      if (key && value) acc[key] = value;
      return acc;
    }, {});

    res.json({
      success: true,
      data: {
        status: 'connected',
        latency: `${latency}ms`,
        memory: {
          used: memoryInfo.used_memory_human,
          peak: memoryInfo.used_memory_peak_human,
          fragmentation: memoryInfo.mem_fragmentation_ratio
        }
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Redis connection failed',
      details: error.message
    });
  }
});

export default router;