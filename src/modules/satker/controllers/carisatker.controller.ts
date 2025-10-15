import { Request, Response } from "express";
import { Op } from "sequelize";
import Carisatker from '../../../models/Carisatker.js';
import logger from '../../../config/logger.js';
import sequelize from '../../../config/sequelize.js';

// Dynamically detect available columns to maximize returned fields
let CACHED_ATTRIBUTES: string[] | null = null;
async function getAvailableAttributes(): Promise<string[]> {
  if (CACHED_ATTRIBUTES) return CACHED_ATTRIBUTES;
  try {
    // PostgreSQL compatible: use information_schema instead of describeTable
    const [results] = await sequelize.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'carisatker'
      ORDER BY ordinal_position
    `);
    const dbCols = (results as any[]).map(r => r.column_name);
    const modelCols = Object.keys((Carisatker as any).rawAttributes || {});
    const attrs = modelCols.filter((c) => dbCols.includes(c));
    CACHED_ATTRIBUTES = attrs.length ? attrs : modelCols;
    (logger as any).info("[carisatker] Attributes resolved", {
      count: CACHED_ATTRIBUTES.length,
      sample: CACHED_ATTRIBUTES.slice(0, 10),
    });
    return CACHED_ATTRIBUTES;
  } catch (e: any) {
    const fallback = Object.keys((Carisatker as any).rawAttributes || {});
    (logger as any).warn("[carisatker] Column detection failed, using model attributes", {
      error: e?.message,
      count: fallback.length,
    });
    CACHED_ATTRIBUTES = fallback;
    return CACHED_ATTRIBUTES;
  }
}

/**
 * Get all Carisatker with optional search functionality
 * GET /api/v1/carisatker
 * Behavior preserved from src/controllers/carisatkerController.js
 */
export const getAllCarisatker = async (req: Request | any, res: Response | any) => {
  try {
    // Debug logging for test environment
    if (process.env.NODE_ENV === "test") {
      console.log(`[CONTROLLER DEBUG] getAllCarisatker called`);
      console.log(`[CONTROLLER DEBUG] req.user:`, (req as any).user ? 'exists' : 'undefined');
      console.log(`[CONTROLLER DEBUG] Headers:`, Object.keys(req.headers));
    }

    const { search, limit = 20 } = req.query || {};

    // Build where clause for search
    const whereClause: any = {};
    if (search) {
      whereClause[Op.or] = [
        { kdsatker: { [Op.like]: `%${search}%` } },
        { nmsatker: { [Op.like]: `%${search}%` } },
      ];
    }

    // Parse limit and ensure it's within reasonable bounds
    const parsedLimit = Math.min(parseInt(String(limit)) || 20, 100);

    const attributes = await getAvailableAttributes();
    const carisatkerData = await (Carisatker as any).findAll({
      attributes,
      where: whereClause,
      limit: parsedLimit,
      order: [["kdsatker", "ASC"]],
    });

    (logger as any).info(`Retrieved ${carisatkerData.length} carisatker records`, {
      search,
      limit: parsedLimit,
      userId: (req as any).user?.id,
    });

    return res.json({
      success: true,
      data: carisatkerData,
    });
  } catch (error: any) {
    (logger as any).error("Error retrieving carisatker data:", {
      error: error?.message,
      stack: error?.stack,
      userId: (req as any).user?.id,
    });

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve carisatker data",
      error: process.env.NODE_ENV === "development" ? error?.message : "Internal server error",
    });
  }
};

/**
 * Get Carisatker by specific code
 * GET /api/v1/carisatker/:kdsatker
 * Behavior preserved from src/controllers/carisatkerController.js
 */
export const getCarisatkerByCode = async (req: Request | any, res: Response | any) => {
  try {
    const { kdsatker } = req.params || {};

    if (!kdsatker) {
      return res.status(400).json({
        success: false,
        message: "Kdsatker parameter is required",
      });
    }

    const attributes = await getAvailableAttributes();
    const carisatkerData = await (Carisatker as any).findOne({
      attributes,
      where: { kdsatker },
    });

    if (!carisatkerData) {
      return res.status(404).json({
        success: false,
        message: "Carisatker not found",
      });
    }

    (logger as any).info(`Retrieved carisatker by code: ${kdsatker}`, {
      userId: (req as any).user?.id,
    });

    return res.json({
      success: true,
      data: carisatkerData,
    });
  } catch (error: any) {
    (logger as any).error("Error retrieving carisatker by code:", {
      error: error?.message,
      stack: error?.stack,
      kdsatker: (req as any).params?.kdsatker,
      userId: (req as any).user?.id,
    });

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve carisatker data",
      error: process.env.NODE_ENV === "development" ? error?.message : "Internal server error",
    });
  }
};

