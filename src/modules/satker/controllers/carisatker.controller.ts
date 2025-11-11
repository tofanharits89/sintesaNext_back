import { Request, Response } from "express";
import { Op } from "sequelize";
import Carisatker from "../../../models/Carisatker.js";
import logger from "../../../config/logger.js";
import sequelize from "../../../config/sequelize.js";
import { RbacQueryService } from "../../inquiry-data/services/rbac-query.service.js";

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
    const dbCols = (results as any[]).map((r) => r.column_name);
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
      console.log(`[CONTROLLER DEBUG] req.user:`, (req as any).user ? "exists" : "undefined");
      console.log(`[CONTROLLER DEBUG] Headers:`, Object.keys(req.headers));
    }

    const { search } = req.query || {};

    // Build where clause for search
    const whereClause: any = {};

    // Apply RBAC filtering based on user role first
    const rbacService = new RbacQueryService();
    const rbacCondition = rbacService.getRbacCondition((req as any).user);

    // Debug logging to check user object and RBAC condition
    (logger as any).debug(`[carisatker] User context:`, {
      userId: (req as any).user?.id,
      userRole: (req as any).user?.role,
      kdkanwil: (req as any).user?.kdkanwil,
      kdkppn: (req as any).user?.kdkppn,
      rbacCondition,
    });

    if (rbacCondition) {
      if ((rbacCondition as any).error) {
        // RBAC error - return 403 Forbidden
        (logger as any).warn(`[carisatker] RBAC Error for user ${(req as any).user?.id}:`, {
          error: (rbacCondition as any).error,
          userRole: (req as any).user?.role,
          kdkanwil: (req as any).user?.kdkanwil,
        });
        return res.status(403).json({
          success: false,
          message: (rbacCondition as any).error,
        });
      }

      // Parse RBAC clause to extract field and value
      // Expected format: "main.kdkanwil = '123'" or "main.kdkppn = '456'"
      const clause = (rbacCondition as any).clause;
      (logger as any).debug(`[carisatker] RBAC clause:`, { clause });

      if (clause) {
        const match = clause.match(/main\.(\w+)\s*=\s*'(.+)'/);
        if (match) {
          const field = match[1]; // e.g., 'kdkanwil' or 'kdkppn'
          const value = match[2]; // e.g., '123'

          // Store RBAC filter separately
          (whereClause as any)[field] = value;

          (logger as any).info(`[carisatker] Will apply RBAC filter:`, {
            userId: (req as any).user?.id,
            userRole: (req as any).user?.role,
            field,
            value,
            search,
          });
        }
      }
    }

    if (search) {
      // PostgreSQL-compatible case-insensitive search using ILIKE
      const searchCondition: any = {
        [Op.or]: [
          { kdsatker: { [Op.iLike]: `%${search}%` } }, // PostgreSQL ILIKE for case-insensitive search
          { nmsatker: { [Op.iLike]: `%${search}%` } }, // PostgreSQL ILIKE for case-insensitive search
        ],
      };

      // If we have both RBAC filter and search, use Op.and
      if (Object.keys(whereClause).length > 0) {
        (whereClause as any)[Op.and] = [searchCondition];
      } else {
        Object.assign(whereClause, searchCondition);
      }

      // Debug logging for search
      (logger as any).debug(`[carisatker] Search query for "${search}":`, {
        searchTerm: search,
        whereClause: JSON.stringify(whereClause, null, 2),
      });
    }

    const attributes = await getAvailableAttributes();

    // Log the final whereClause before executing query
    (logger as any).debug(`[carisatker] Final whereClause:`, {
      whereClause: JSON.stringify(whereClause, null, 2),
      hasRbacFilter: Object.keys(whereClause).some(key => key !== 'Op'),
    });

    const carisatkerData = await (Carisatker as any).findAll({
      attributes,
      where: whereClause,
      order: [["kdsatker", "ASC"]],
    });

    // Enhanced logging for debugging search issues
    (logger as any).info(`[carisatker] Retrieved ${carisatkerData.length} carisatker records`, {
      search,
      resultCount: carisatkerData.length,
      userRole: (req as any).user?.role,
      userId: (req as any).user?.id,
      kdkanwil: (req as any).user?.kdkanwil,
      rbacApplied: !!rbacCondition && !(rbacCondition as any).error,
    });

    // Log sample of first few results to verify filtering
    if (carisatkerData.length > 0) {
      (logger as any).debug(`[carisatker] First 3 results:`, carisatkerData.slice(0, 3).map((item: any) => ({
        kdsatker: item.kdsatker,
        nmsatker: item.nmsatker,
        kdkanwil: item.kdkanwil,
      })));
    }

    // Log first few results for debugging
    if (search && carisatkerData.length > 0) {
      (logger as any).debug(
        `[carisatker] First 3 results for search "${search}":`,
        carisatkerData.slice(0, 3).map((item: any) => ({
          kdsatker: item.kdsatker,
          nmsatker: item.nmsatker,
        })),
      );
    } else if (search && carisatkerData.length === 0) {
      (logger as any).warn(`[carisatker] No results found for search "${search}"`);
    }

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

    // Apply RBAC check - ensure user has permission to view this satker
    const rbacService = new RbacQueryService();
    const rbacCondition = rbacService.getRbacCondition((req as any).user);

    if (rbacCondition) {
      if ((rbacCondition as any).error) {
        (logger as any).warn(`[carisatker] RBAC Error for user ${(req as any).user?.id}:`, {
          error: (rbacCondition as any).error,
          userRole: (req as any).user?.role,
          kdsatker,
        });
        return res.status(403).json({
          success: false,
          message: (rbacCondition as any).error,
        });
      }

      // Check if the retrieved satker matches the user's jurisdiction
      const clause = (rbacCondition as any).clause;
      if (clause) {
        const match = clause.match(/main\.(\w+)\s*=\s*'(.+)'/);
        if (match) {
          const field = match[1]; // e.g., 'kdkanwil' or 'kdkppn'
          const expectedValue = match[2]; // e.g., '123'
          const actualValue = carisatkerData[field];

          if (actualValue !== expectedValue) {
            (logger as any).warn(`[carisatker] Access denied - user attempted to access unauthorized satker:`, {
              userId: (req as any).user?.id,
              userRole: (req as any).user?.role,
              kdsatker,
              requestedField: field,
              expectedValue,
              actualValue,
            });
            return res.status(403).json({
              success: false,
              message: "Anda tidak memiliki akses untuk melihat data satker ini",
            });
          }

          (logger as any).info(`[carisatker] RBAC check passed:`, {
            userId: (req as any).user?.id,
            userRole: (req as any).user?.role,
            kdsatker,
            field,
            value: actualValue,
          });
        }
      }
    }

    (logger as any).info(`Retrieved carisatker by code: ${kdsatker}`, {
      userId: (req as any).user?.id,
      userRole: (req as any).user?.role,
      rbacApplied: !!rbacCondition && !(rbacCondition as any).error,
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
