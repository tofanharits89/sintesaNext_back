/**
 * Admin Monitoring Routes
 * Provides endpoints for monitoring errors, logs, and system health
 * 
 * SECURITY: These routes should be protected with admin authentication!
 */

import express, { Request, Response } from 'express';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import logger from '../config/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const router = express.Router();

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Read and parse log file
 */
async function readLogFile(filename: string, maxLines: number = 100): Promise<any[]> {
  try {
    const logPath = path.join(__dirname, '../../logs', filename);
    const content = await fs.readFile(logPath, 'utf-8');
    
    return content
      .split('\n')
      .filter(line => line.trim())
      .slice(-maxLines)
      .map(line => {
        try {
          return JSON.parse(line);
        } catch {
          // If not JSON, return as plain text
          return { message: line, timestamp: new Date().toISOString() };
        }
      })
      .reverse(); // Most recent first
  } catch (error: any) {
    logger.warn(`Failed to read log file: ${filename}`, { error: error.message });
    return [];
  }
}

/**
 * Get list of log files
 */
async function getLogFiles(): Promise<string[]> {
  try {
    const logsDir = path.join(__dirname, '../../logs');
    const files = await fs.readdir(logsDir);
    return files.filter(f => f.endsWith('.log'));
  } catch {
    return [];
  }
}

/**
 * Parse error statistics
 */
function getErrorStats(errors: any[]) {
  const now = Date.now();
  const oneHourAgo = now - (60 * 60 * 1000);
  const oneDayAgo = now - (24 * 60 * 60 * 1000);
  
  return {
    total: errors.length,
    lastHour: errors.filter(e => new Date(e.timestamp).getTime() > oneHourAgo).length,
    lastDay: errors.filter(e => new Date(e.timestamp).getTime() > oneDayAgo).length,
    byType: errors.reduce((acc, e) => {
      const type = e.metadata?.type || e.type || 'unknown';
      acc[type] = (acc[type] || 0) + 1;
      return acc;
    }, {} as Record<string, number>),
  };
}

// ============================================================================
// ROUTES
// ============================================================================

/**
 * GET /admin/monitoring/errors
 * Get recent errors with statistics
 */
router.get('/errors', async (req: Request, res: Response) => {
  try {
    const limit = parseInt(req.query.limit as string) || 100;
    
    // Find today's error log file
    const today = new Date().toISOString().split('T')[0];
    const errorFile = `error-${today}.log`;
    
    const errors = await readLogFile(errorFile, limit);
    const stats = getErrorStats(errors);
    
    res.json({
      success: true,
      stats,
      errors: errors.map(e => ({
        timestamp: e.timestamp,
        message: e.message,
        level: e.level,
        stack: e.metadata?.stack?.split('\n')[0], // First line only
        type: e.metadata?.type,
        requestId: e.metadata?.requestId,
      })),
    });
  } catch (error: any) {
    logger.error('Failed to fetch errors', { error: error.message });
    res.status(500).json({
      success: false,
      error: 'Failed to fetch errors',
    });
  }
});

/**
 * GET /admin/monitoring/logs
 * Get recent logs (all levels)
 */
router.get('/logs', async (req: Request, res: Response) => {
  try {
    const limit = parseInt(req.query.limit as string) || 50;
    const level = req.query.level as string;
    
    // Find today's combined log file
    const today = new Date().toISOString().split('T')[0];
    const logFile = `combined-${today}.log`;
    
    let logs = await readLogFile(logFile, limit * 2); // Read more to filter
    
    // Filter by level if specified
    if (level) {
      logs = logs.filter(log => log.level === level);
    }
    
    res.json({
      success: true,
      count: logs.slice(0, limit).length,
      logs: logs.slice(0, limit).map(l => ({
        timestamp: l.timestamp,
        level: l.level,
        message: l.message,
        service: l.service,
        requestId: l.metadata?.requestId,
      })),
    });
  } catch (error: any) {
    logger.error('Failed to fetch logs', { error: error.message });
    res.status(500).json({
      success: false,
      error: 'Failed to fetch logs',
    });
  }
});

/**
 * GET /admin/monitoring/health
 * System health check with error rate
 */
router.get('/health', async (req: Request, res: Response) => {
  try {
    const today = new Date().toISOString().split('T')[0];
    const errorFile = `error-${today}.log`;
    
    const errors = await readLogFile(errorFile, 1000);
    const stats = getErrorStats(errors);
    
    // Determine health status
    let status = 'healthy';
    let issues = [];
    
    if (stats.lastHour > 50) {
      status = 'degraded';
      issues.push('High error rate in last hour');
    }
    
    if (stats.lastHour > 100) {
      status = 'unhealthy';
      issues.push('Critical error rate');
    }
    
    res.json({
      success: true,
      status,
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      errors: stats,
      issues,
      memory: {
        used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
        unit: 'MB',
      },
    });
  } catch (error: any) {
    logger.error('Failed to check health', { error: error.message });
    res.status(500).json({
      success: false,
      error: 'Failed to check health',
    });
  }
});

/**
 * GET /admin/monitoring/files
 * List available log files
 */
router.get('/files', async (req: Request, res: Response) => {
  try {
    const files = await getLogFiles();
    
    res.json({
      success: true,
      files: files.map(f => ({
        name: f,
        type: f.includes('error') ? 'error' : 'combined',
      })),
    });
  } catch (error: any) {
    logger.error('Failed to list log files', { error: error.message });
    res.status(500).json({
      success: false,
      error: 'Failed to list log files',
    });
  }
});

/**
 * GET /admin/monitoring/search
 * Search logs by keyword
 */
router.get('/search', async (req: Request, res: Response) => {
  try {
    const query = req.query.q as string;
    const limit = parseInt(req.query.limit as string) || 50;
    
    if (!query) {
      return res.status(400).json({
        success: false,
        error: 'Query parameter "q" is required',
      });
    }
    
    const today = new Date().toISOString().split('T')[0];
    const logFile = `combined-${today}.log`;
    
    const logs = await readLogFile(logFile, 1000);
    const results = logs.filter(log => 
      JSON.stringify(log).toLowerCase().includes(query.toLowerCase())
    ).slice(0, limit);
    
    res.json({
      success: true,
      query,
      count: results.length,
      results: results.map(l => ({
        timestamp: l.timestamp,
        level: l.level,
        message: l.message,
        requestId: l.metadata?.requestId,
      })),
    });
  } catch (error: any) {
    logger.error('Failed to search logs', { error: error.message });
    res.status(500).json({
      success: false,
      error: 'Failed to search logs',
    });
  }
});

export default router;
