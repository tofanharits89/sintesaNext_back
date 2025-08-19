import { Op } from 'sequelize';
import Carisatker from '../models/Carisatker.js';
import logger from '../config/logger.js';

/**
 * Get all Carisatker with optional search functionality
 * GET /api/v1/carisatker
 */
export const getAllCarisatker = async (req, res) => {
  try {
    const { search, limit = 20 } = req.query;
    
    // Build where clause for search
    const whereClause = {};
    if (search) {
      whereClause[Op.or] = [
        { kdsatker: { [Op.like]: `%${search}%` } },
        { nmsatker: { [Op.like]: `%${search}%` } }
      ];
    }

    // Parse limit and ensure it's within reasonable bounds
    const parsedLimit = Math.min(parseInt(limit) || 20, 100);

    const carisatkerData = await Carisatker.findAll({
      where: whereClause,
      limit: parsedLimit,
      order: [['kdsatker', 'ASC']],
    });

    logger.info(`Retrieved ${carisatkerData.length} carisatker records`, {
      search,
      limit: parsedLimit,
      userId: req.user?.id,
    });

    res.json({
      success: true,
      data: carisatkerData,
    });
  } catch (error) {
    logger.error('Error retrieving carisatker data:', {
      error: error.message,
      stack: error.stack,
      userId: req.user?.id,
    });

    res.status(500).json({
      success: false,
      message: 'Failed to retrieve carisatker data',
      error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error',
    });
  }
};

/**
 * Get Carisatker by specific code
 * GET /api/v1/carisatker/:kdsatker
 */
export const getCarisatkerByCode = async (req, res) => {
  try {
    const { kdsatker } = req.params;

    if (!kdsatker) {
      return res.status(400).json({
        success: false,
        message: 'Kdsatker parameter is required',
      });
    }

    const carisatkerData = await Carisatker.findOne({
      where: { kdsatker },
    });

    if (!carisatkerData) {
      return res.status(404).json({
        success: false,
        message: 'Carisatker not found',
      });
    }

    logger.info(`Retrieved carisatker by code: ${kdsatker}`, {
      userId: req.user?.id,
    });

    res.json({
      success: true,
      data: carisatkerData,
    });
  } catch (error) {
    logger.error('Error retrieving carisatker by code:', {
      error: error.message,
      stack: error.stack,
      kdsatker: req.params.kdsatker,
      userId: req.user?.id,
    });

    res.status(500).json({
      success: false,
      message: 'Failed to retrieve carisatker data',
      error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error',
    });
  }
};