import { SavedQueryService } from "../services/savedQueryService.js";
import logger from "../config/logger.ts";
import { handleControllerError } from "../utils/controllerHelpers.js";
import { sendSuccess, sendCreated, sendNoContent, sendError, sendNotFound } from "../utils/responseHelpers.js";

/**
 * Controller for saved query operations
 */
export class SavedQueryController {
  /**
   * Create a new saved query
   */
  static async createQuery(req, res) {
    try {
      const { name, description, reportParams, activeFilters, filterValues, scope } = req.body;
      const userId = req.user.id;

      // Prepare query data
      const queryData = {
        name: name.trim(),
        description: description?.trim(),
        reportParams,
        activeFilters,
        filterValues,
        userId,
        scope: scope || "general",
      };

      // Create the query
      const savedQuery = await SavedQueryService.createQuery(queryData);

      logger.info(`Saved query created successfully: ${savedQuery.id} by user: ${userId}`);

      return sendCreated(res, savedQuery, "Query saved successfully");
    } catch (error) {
      return handleControllerError(res, error, "SavedQueryController.createQuery", "Failed to save query");
    }
  }

  /**
   * Get user's saved queries with pagination and search
   */
  static async getUserQueries(req, res) {
    try {
      const userId = req.user.id;
      const { page = 1, limit = 20, search, scope } = req.query;

      const options = {
        page: parseInt(page),
        limit: parseInt(limit),
        search: search?.trim(),
        scope: scope?.toString().trim(),
      };

      const result = await SavedQueryService.getUserQueries(userId, options);

      return sendSuccess(res, result, "Saved queries retrieved successfully");
    } catch (error) {
      return handleControllerError(res, error, "SavedQueryController.getUserQueries", "Failed to retrieve saved queries");
    }
  }

  /**
   * Get a single saved query by ID
   */
  static async getQueryById(req, res) {
    try {
      // The query is already attached to req.savedQuery by verifyQueryOwnership middleware
      const savedQuery = req.savedQuery;

      return sendSuccess(res, savedQuery, "Saved query retrieved successfully");
    } catch (error) {
      return handleControllerError(res, error, "SavedQueryController.getQueryById", "Failed to retrieve saved query");
    }
  }

  /**
   * Update a saved query (name and description only)
   */
  static async updateQuery(req, res) {
    try {
      const queryId = req.params.id;
      const userId = req.user.id;
      const { name, description } = req.body;

      // Prepare update data
      const updateData = {};
      if (name !== undefined) updateData.name = name.trim();
      if (description !== undefined) updateData.description = description?.trim();

      const updatedQuery = await SavedQueryService.updateQuery(queryId, userId, updateData);

      if (!updatedQuery) {
        return sendNotFound(res, "Saved query not found or access denied");
      }

      return sendSuccess(res, updatedQuery, "Query updated successfully");
    } catch (error) {
      return handleControllerError(res, error, "SavedQueryController.updateQuery", "Failed to update query");
    }
  }

  /**
   * Delete a saved query
   */
  static async deleteQuery(req, res) {
    try {
      const queryId = req.params.id;
      const userId = req.user.id;

      const deleted = await SavedQueryService.deleteQuery(queryId, userId);

      if (!deleted) {
        return sendNotFound(res, "Saved query not found or access denied");
      }

      return sendNoContent(res);
    } catch (error) {
      return handleControllerError(res, error, "SavedQueryController.deleteQuery", "Failed to delete query");
    }
  }

  /**
   * Bulk delete saved queries
   */
  static async bulkDeleteQueries(req, res) {
    try {
      const { queryIds } = req.body;
      const userId = req.user.id;

      const deletedCount = await SavedQueryService.bulkDeleteQueries(queryIds, userId);

      return sendSuccess(res, {
        deletedCount,
        requestedCount: queryIds.length,
      }, `Successfully deleted ${deletedCount} queries`);
    } catch (error) {
      return handleControllerError(res, error, "SavedQueryController.bulkDeleteQueries", "Failed to delete queries");
    }
  }

  /**
   * Get user's saved query statistics
   */
  static async getQueryStats(req, res) {
    try {
      const userId = req.user.id;
      const stats = await SavedQueryService.getUserQueryStats(userId);

      return sendSuccess(res, stats, "Query statistics retrieved successfully");
    } catch (error) {
      return handleControllerError(res, error, "SavedQueryController.getQueryStats", "Failed to retrieve query statistics");
    }
  }

  /**
   * Check if a query name exists for the user
   */
  static async checkNameExists(req, res) {
    try {
      const userId = req.user.id;
      const { name } = req.query;
      const { excludeId, scope } = req.query;

      if (!name) {
        return sendError(res, "Query name is required", 400, "MISSING_QUERY_NAME");
      }

      const exists = await SavedQueryService.isNameExists(
        userId,
        name.trim(),
        excludeId,
        scope?.toString().trim() || "general",
      );

      return sendSuccess(res, {
        exists,
        name: name.trim(),
      });
    } catch (error) {
      return handleControllerError(res, error, "SavedQueryController.checkNameExists", "Failed to check query name");
    }
  }


}
