import type { Request, Response } from "express";
import { SavedQueryService } from '../services/saved-query.service.js';
import logger from '../../../config/logger.js';
import { handleControllerError } from '../../../utils/controllerHelpers.js';
import { sendSuccess, sendCreated, sendNoContent, sendError, sendNotFound } from '../../../utils/responseHelpers.js';

/**
 * Controller for saved query operations (TypeScript counterpart)
 * Matches behavior of controllers/savedQueryController.js
 */
export class SavedQueryController {
  /**
   * Create a new saved query
   */
  static async createQuery(req: Request, res: Response) {
    try {
      const { name, description, reportParams, activeFilters, filterValues, scope } = (req as any).body;
      const userId = (req as any).user.id;

      // Prepare query data
      const queryData = {
        name: (name as string).trim(),
        description: description?.trim(),
        reportParams,
        activeFilters,
        filterValues,
        userId,
        scope: scope || "general",
      };

      // Create the query
      const savedQuery = await SavedQueryService.createQuery(queryData as any);

      logger.info(`Saved query created successfully: ${(savedQuery as any).id} by user: ${userId}`);

      return sendCreated(res, savedQuery, "Query saved successfully");
    } catch (error: any) {
      return handleControllerError(res, error, "SavedQueryController.createQuery", "Failed to save query");
    }
  }

  /**
   * Get user's saved queries with pagination and search
   */
  static async getUserQueries(req: Request, res: Response) {
    try {
      const userId = (req as any).user.id;
      const { page = 1, limit = 20, search, scope } = (req as any).query;

      const options = {
        page: parseInt(page as string),
        limit: parseInt(limit as string),
        search: (search as string | undefined)?.trim(),
        scope: (scope as string | undefined)?.toString().trim(),
      } as any;

      const result = await SavedQueryService.getUserQueries(userId, options);

      return sendSuccess(res, result, "Saved queries retrieved successfully");
    } catch (error: any) {
      return handleControllerError(
        res,
        error,
        "SavedQueryController.getUserQueries",
        "Failed to retrieve saved queries",
      );
    }
  }

  /**
   * Get a single saved query by ID
   */
  static async getQueryById(req: Request, res: Response) {
    try {
      // The query is already attached to req.savedQuery by verifyQueryOwnership middleware
      const savedQuery = (req as any).savedQuery;

      return sendSuccess(res, savedQuery, "Saved query retrieved successfully");
    } catch (error: any) {
      return handleControllerError(
        res,
        error,
        "SavedQueryController.getQueryById",
        "Failed to retrieve saved query",
      );
    }
  }

  /**
   * Update a saved query (name and description only)
   */
  static async updateQuery(req: Request, res: Response) {
    try {
      const queryId = (req as any).params.id;
      const userId = (req as any).user.id;
      const { name, description } = (req as any).body;

      // Prepare update data
      const updateData: any = {};
      if (name !== undefined) updateData.name = (name as string).trim();
      if (description !== undefined) updateData.description = (description as string | undefined)?.trim();

      const updatedQuery = await SavedQueryService.updateQuery(queryId, userId, updateData);

      if (!updatedQuery) {
        return sendNotFound(res, "Saved query not found or access denied");
      }

      return sendSuccess(res, updatedQuery, "Query updated successfully");
    } catch (error: any) {
      return handleControllerError(res, error, "SavedQueryController.updateQuery", "Failed to update query");
    }
  }

  /**
   * Delete a saved query
   */
  static async deleteQuery(req: Request, res: Response) {
    try {
      const queryId = (req as any).params.id;
      const userId = (req as any).user.id;

      const deleted = await SavedQueryService.deleteQuery(queryId, userId);

      if (!deleted) {
        return sendNotFound(res, "Saved query not found or access denied");
      }

      return sendNoContent(res);
    } catch (error: any) {
      return handleControllerError(res, error, "SavedQueryController.deleteQuery", "Failed to delete query");
    }
  }

  /**
   * Bulk delete saved queries
   */
  static async bulkDeleteQueries(req: Request, res: Response) {
    try {
      const { queryIds } = (req as any).body;
      const userId = (req as any).user.id;

      const deletedCount = await SavedQueryService.bulkDeleteQueries(queryIds, userId);

      return sendSuccess(
        res,
        {
          deletedCount,
          requestedCount: (queryIds as any[]).length,
        },
        `Successfully deleted ${deletedCount} queries`,
      );
    } catch (error: any) {
      return handleControllerError(
        res,
        error,
        "SavedQueryController.bulkDeleteQueries",
        "Failed to delete queries",
      );
    }
  }

  /**
   * Get user's saved query statistics
   */
  static async getQueryStats(req: Request, res: Response) {
    try {
      const userId = (req as any).user.id;
      const stats = await SavedQueryService.getUserQueryStats(userId);

      return sendSuccess(res, stats, "Query statistics retrieved successfully");
    } catch (error: any) {
      return handleControllerError(
        res,
        error,
        "SavedQueryController.getQueryStats",
        "Failed to retrieve query statistics",
      );
    }
  }

  /**
   * Check if a query name exists for the user
   */
  static async checkNameExists(req: Request, res: Response) {
    try {
      const userId = (req as any).user.id;
      const { name } = (req as any).query;
      const { excludeId, scope } = (req as any).query;

      if (!name) {
        return sendError(res, "Query name is required", 400, "MISSING_QUERY_NAME");
      }

      const exists = await SavedQueryService.isNameExists(
        userId,
        (name as string).trim(),
        excludeId as string,
        (scope as string | undefined)?.toString().trim() || "general",
      );

      return sendSuccess(res, {
        exists,
        name: (name as string).trim(),
      });
    } catch (error: any) {
      return handleControllerError(
        res,
        error,
        "SavedQueryController.checkNameExists",
        "Failed to check query name",
      );
    }
  }
}
