import { Request, Response, NextFunction } from "express";
import { authenticate } from "../../../middleware/auth.js";
import logger from "../../../config/logger.js";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";

// Request augmentation for savedQuery moved to src/types/express/index.d.ts

/**
 * Rate limiter for saved query operations
 */
export const savedQueryRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each user to 100 requests per windowMs
  message: {
    success: false,
    message: "Too many saved query requests, please try again later",
    error: {
      code: "RATE_LIMIT_EXCEEDED",
      details: "Maximum 100 requests per 15 minutes",
    },
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: Request) => {
    // Use user ID for rate limiting if available, otherwise use IPv6-safe helper
    return req.user?.id ?? ipKeyGenerator(req as any);
  },
  skip: (req: Request) => {
    // Skip rate limiting in test environment or for admin users
    if (process.env.NODE_ENV === "test") return true;
    return req.user?.role === "super_admin";
  },
});

/**
 * Middleware to verify user ownership of a saved query
 * Should be used after authentication middleware
 */
export const verifyQueryOwnership = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const queryId = req.params?.id;

    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Authentication required",
        error: { code: "AUTHENTICATION_REQUIRED" },
      });
      return;
    }

    if (!queryId) {
      res.status(400).json({
        success: false,
        message: "Query ID is required",
        error: { code: "MISSING_QUERY_ID" },
      });
      return;
    }

    // Lightweight format validation compatible with existing IDs (e.g., "query-123")
    if (typeof queryId !== "string" || !/[0-9]/.test(queryId)) {
      res.status(400).json({
        success: false,
        message: "Invalid query ID format",
        error: { code: "INVALID_QUERY_ID" },
      });
      return;
    }

    const userId = req.user.id;

    // Find the saved query and verify ownership (dynamic import to allow Jest mocking)
    const { SavedQuery } = await import("../../../models/index.js");
    const savedQuery = await SavedQuery.findOne({
      where: {
        id: queryId,
        user_id: userId,
      },
    });

    if (!savedQuery) {
      logger.warn(`Query access denied: User ${userId} attempted to access query ${queryId}`);
      res.status(404).json({
        success: false,
        message: "Saved query not found or access denied",
        error: { code: "QUERY_NOT_FOUND" },
      });
      return;
    }

    // Attach the query to the request for use in the route handler
    req.savedQuery = savedQuery;
    next();
  } catch (error: any) {
    logger.error("Error verifying query ownership:", error);
    res.status(500).json({
      success: false,
      message: "Failed to verify query ownership",
      error: { code: "DATABASE_ERROR" },
    });
  }
};

/**
 * Middleware to verify admin access for saved query management
 * Allows admins to access any user's saved queries
 */
export const verifyQueryAccessOrAdmin = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const queryIdParam = req.params.id;
    const queryId = Array.isArray(queryIdParam) ? queryIdParam[0] : queryIdParam;
    const userId = req.user.id;
    const userRole = req.user.role;

    if (!queryId) {
      res.status(400).json({
        success: false,
        message: "Query ID is required",
      });
      return;
    }

    // Admin users can access any query
    if (["super_admin", "co_admin"].includes(userRole)) {
      const { SavedQuery } = await import("../../../models/index.js");
      const savedQuery = await SavedQuery.findByPk(queryId);
      if (!savedQuery) {
        res.status(404).json({
          success: false,
          message: "Saved query not found",
        });
        return;
      }
      req.savedQuery = savedQuery;
      return next();
    }

    // Regular users can only access their own queries
    const { SavedQuery } = await import("../../../models/index.js");
    const savedQuery = await SavedQuery.findOne({
      where: {
        id: queryId,
        user_id: userId,
      },
    });

    if (!savedQuery) {
      logger.warn(`Query access denied: User ${userId} attempted to access query ${queryId}`);
      res.status(404).json({
        success: false,
        message: "Saved query not found or access denied",
      });
      return;
    }

    req.savedQuery = savedQuery;
    next();
  } catch (error: any) {
    logger.error("Error verifying query access:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

/**
 * Middleware to validate saved query creation/update data
 */
export const validateSavedQueryData = (req: Request, res: Response, next: NextFunction): void => {
  try {
    const { name, description, reportParams, activeFilters, filterValues } = req.body || {};

    // Validate required fields for creation
    if (req.method === "POST") {
      if (!name || typeof name !== "string" || name.trim().length === 0) {
        res.status(400).json({
          success: false,
          message: "Query name is required and must be a non-empty string",
        });
        return;
      }

      if (!reportParams || typeof reportParams !== "object") {
        res.status(400).json({
          success: false,
          message: "Report parameters are required and must be an object",
        });
        return;
      }

      if (!activeFilters || !Array.isArray(activeFilters)) {
        res.status(400).json({
          success: false,
          message: "Active filters are required and must be an array",
        });
        return;
      }

      if (!filterValues || typeof filterValues !== "object" || Array.isArray(filterValues)) {
        res.status(400).json({
          success: false,
          message: "Filter values are required and must be an object",
        });
        return;
      }
    }

    // Validate fields for updates (optional fields)
    if (name !== undefined && (typeof name !== "string" || name.trim().length === 0)) {
      res.status(400).json({
        success: false,
        message: "Query name must be a non-empty string",
      });
      return;
    }

    if (description !== undefined && typeof description !== "string") {
      res.status(400).json({
        success: false,
        message: "Description must be a string",
      });
      return;
    }

    // Validate name length
    if (name && name.length > 255) {
      res.status(400).json({
        success: false,
        message: "Query name must be less than 255 characters",
      });
      return;
    }

    // Validate description length
    if (description && description.length > 1000) {
      res.status(400).json({
        success: false,
        message: "Description must be less than 1000 characters",
      });
      return;
    }

    next();
  } catch (error: any) {
    logger.error("Error validating saved query data:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

/**
 * Combined middleware for saved query authentication and rate limiting
 * Use this for most saved query endpoints
 */
export const savedQueryAuth = [authenticate, savedQueryRateLimit];

/**
 * Combined middleware for saved query operations that require ownership verification
 */
export const savedQueryOwnerAuth = [authenticate, savedQueryRateLimit, verifyQueryOwnership];

/**
 * Combined middleware for saved query operations that allow admin access
 */
export const savedQueryAdminAuth = [authenticate, savedQueryRateLimit, verifyQueryAccessOrAdmin];
