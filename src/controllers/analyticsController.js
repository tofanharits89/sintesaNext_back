import { LoginHistoryService } from '../services/loginHistoryService.js';
import logger from '../config/logger.js';

/**
 * Get weekly login statistics
 */
export const getWeeklyLoginStats = async (req, res) => {
  try {
    const { days = 7 } = req.query;
    const stats = await LoginHistoryService.getWeeklyStats(parseInt(days));
    
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - parseInt(days) + 1);
    
    const endDate = new Date();
    
    res.json({
      success: true,
      data: stats,
      period: {
        startDate: startDate.toISOString().split('T')[0],
        endDate: endDate.toISOString().split('T')[0],
        days: parseInt(days),
      },
    });
  } catch (error) {
    logger.error('Error getting weekly login stats:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to get weekly login statistics',
      error: error.message,
    });
  }
};

/**
 * Get detailed login history
 */
export const getLoginHistory = async (req, res) => {
  try {
    const {
      startDate,
      endDate,
      limit = 100,
      offset = 0,
      userId,
    } = req.query;

    const result = await LoginHistoryService.getLoginHistory({
      startDate,
      endDate,
      limit,
      offset,
      userId,
    });

    res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    logger.error('Error getting login history:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to get login history',
      error: error.message,
    });
  }
};