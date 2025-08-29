import { SavedQueryService } from "../services/savedQueryService.js";
import logger from "../config/logger.js";

/**
 * Controller for saved query operations
 */
export class SavedQueryController {
  /**
   * Create a new saved query
   */
  static async createQuery(req, res) {
    try {
      const {
        name,
        description,
        reportParams,
        activeFilters,
        filterValues,
        scope,
      } = req.body;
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

      logger.info(
        `Saved query created successfully: ${savedQuery.id} by user: ${userId}`
      );

      return res.status(201).json({
        success: true,
        message: "Query saved successfully",
        data: savedQuery,
      });
    } catch (error) {
      return SavedQueryController.handleError(
        res,
        error,
        "Failed to save query"
      );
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

      return res.status(200).json({
        success: true,
        message: "Saved queries retrieved successfully",
        data: result,
      });
    } catch (error) {
      return SavedQueryController.handleError(
        res,
        error,
        "Failed to retrieve saved queries"
      );
    }
  }

  /**
   * Get a single saved query by ID
   */
  static async getQueryById(req, res) {
    try {
      // The query is already attached to req.savedQuery by verifyQueryOwnership middleware
      const savedQuery = req.savedQuery;

      return res.status(200).json({
        success: true,
        message: "Saved query retrieved successfully",
        data: savedQuery,
      });
    } catch (error) {
      return SavedQueryController.handleError(
        res,
        error,
        "Failed to retrieve saved query"
      );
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
      if (description !== undefined)
        updateData.description = description?.trim();

      const updatedQuery = await SavedQueryService.updateQuery(
        queryId,
        userId,
        updateData
      );

      if (!updatedQuery) {
        return res.status(404).json({
          success: false,
          message: "Saved query not found or access denied",
          error: {
            code: "QUERY_NOT_FOUND",
          },
        });
      }

      return res.status(200).json({
        success: true,
        message: "Query updated successfully",
        data: updatedQuery,
      });
    } catch (error) {
      return SavedQueryController.handleError(
        res,
        error,
        "Failed to update query"
      );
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
        return res.status(404).json({
          success: false,
          message: "Saved query not found or access denied",
          error: {
            code: "QUERY_NOT_FOUND",
          },
        });
      }

      return res.status(204).send();
    } catch (error) {
      return SavedQueryController.handleError(
        res,
        error,
        "Failed to delete query"
      );
    }
  }

  /**
   * Bulk delete saved queries
   */
  static async bulkDeleteQueries(req, res) {
    try {
      const { queryIds } = req.body;
      const userId = req.user.id;

      const deletedCount = await SavedQueryService.bulkDeleteQueries(
        queryIds,
        userId
      );

      return res.status(200).json({
        success: true,
        message: `Successfully deleted ${deletedCount} queries`,
        data: {
          deletedCount,
          requestedCount: queryIds.length,
        },
      });
    } catch (error) {
      return SavedQueryController.handleError(
        res,
        error,
        "Failed to delete queries"
      );
    }
  }

  /**
   * Get user's saved query statistics
   */
  static async getQueryStats(req, res) {
    try {
      const userId = req.user.id;
      const stats = await SavedQueryService.getUserQueryStats(userId);

      return res.status(200).json({
        success: true,
        message: "Query statistics retrieved successfully",
        data: stats,
      });
    } catch (error) {
      return SavedQueryController.handleError(
        res,
        error,
        "Failed to retrieve query statistics"
      );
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
        return res.status(400).json({
          success: false,
          message: "Query name is required",
          error: {
            code: "MISSING_QUERY_NAME",
          },
        });
      }

      const exists = await SavedQueryService.isNameExists(
        userId,
        name.trim(),
        excludeId,
        scope?.toString().trim() || "general"
      );

      return res.status(200).json({
        success: true,
        data: {
          exists,
          name: name.trim(),
        },
      });
    } catch (error) {
      return SavedQueryController.handleError(
        res,
        error,
        "Failed to check query name"
      );
    }
  }

  /**
   * Handle errors consistently across all controller methods
   */
  static handleError(res, error, defaultMessage) {
    logger.error(`SavedQueryController error: ${error.message}`, {
      stack: error.stack,
      name: error.name,
    });

    // Handle specific database errors
    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(400).json({
        success: false,
        message: "A query with this name already exists",
        error: {
          code: "DUPLICATE_QUERY_NAME",
          field: "name",
        },
      });
    }

    if (error.name === "SequelizeValidationError") {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: error.errors.map((err) => ({
          field: err.path,
          message: err.message,
          value: err.value,
        })),
      });
    }

    if (error.name === "SequelizeForeignKeyConstraintError") {
      return res.status(400).json({
        success: false,
        message: "Invalid user reference",
        error: {
          code: "INVALID_USER_ID",
        },
      });
    }

    if (error.name === "SequelizeDatabaseError") {
      return res.status(500).json({
        success: false,
        message: "Database operation failed",
        error: {
          code: "DATABASE_ERROR",
        },
      });
    }

    // Handle validation errors from express-validator
    if (error.array && typeof error.array === "function") {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: error.array().map((err) => ({
          field: err.path || err.param,
          message: err.msg,
          value: err.value,
        })),
      });
    }

    // Default error response
    return res.status(500).json({
      success: false,
      message: defaultMessage,
      error: {
        code: "INTERNAL_SERVER_ERROR",
      },
    });
  }
}
