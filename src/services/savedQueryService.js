import { SavedQuery, User } from "../models/index.js";
import { Op } from "sequelize";
import sequelize from "../config/sequelize.js";
import logger from "../config/logger.js";

export class SavedQueryService {
  /**
   * Create a new saved query
   * @param {Object} queryData - The query data to save
   * @param {string} queryData.name - Query name
   * @param {string} queryData.description - Query description (optional)
   * @param {Object} queryData.reportParams - Report parameters
   * @param {Array} queryData.activeFilters - Active filters array
   * @param {Object} queryData.filterValues - Filter values object
   * @param {string} queryData.userId - User ID
   * @returns {Promise<SavedQuery>} The created saved query
   */
  static async createQuery(queryData) {
    try {
      const savedQuery = await SavedQuery.create({
        name: queryData.name,
        description: queryData.description,
        report_params: queryData.reportParams,
        active_filters: queryData.activeFilters,
        filter_values: queryData.filterValues,
        user_id: queryData.userId,
        scope: queryData.scope || "general",
      });

      logger.info(
        `Saved query created: ${savedQuery.id} for user: ${queryData.userId}`
      );
      return savedQuery;
    } catch (error) {
      logger.error("Error creating saved query:", error);
      throw error;
    }
  }

  /**
   * Get saved queries for a user with pagination and search
   * @param {string} userId - User ID
   * @param {Object} options - Query options
   * @param {number} options.page - Page number (default: 1)
   * @param {number} options.limit - Items per page (default: 20)
   * @param {string} options.search - Search term for query names
   * @returns {Promise<Object>} Paginated saved queries
   */
  static async getUserQueries(userId, options = {}) {
    try {
      const { page = 1, limit = 20, search, scope } = options;
      const offset = (page - 1) * limit;

      const whereClause = {
        user_id: userId,
      };

      if (scope) {
        whereClause.scope = scope;
      }

      if (search) {
        whereClause.name = {
          [Op.like]: `%${search}%`,
        };
      }

      const { count, rows } = await SavedQuery.findAndCountAll({
        where: whereClause,
        order: [["created_at", "DESC"]],
        limit: parseInt(limit),
        offset: parseInt(offset),
      });

      return {
        queries: rows,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total: count,
          totalPages: Math.ceil(count / limit),
        },
      };
    } catch (error) {
      logger.error("Error getting user queries:", error);
      throw error;
    }
  }

  /**
   * Get a single saved query by ID
   * @param {string} queryId - Query ID
   * @param {string} userId - User ID (for ownership verification)
   * @returns {Promise<SavedQuery|null>} The saved query or null if not found
   */
  static async getQueryById(queryId, userId) {
    try {
      const savedQuery = await SavedQuery.findOne({
        where: {
          id: queryId,
          user_id: userId,
        },
      });

      return savedQuery;
    } catch (error) {
      logger.error("Error getting saved query by ID:", error);
      throw error;
    }
  }

  /**
   * Update a saved query
   * @param {string} queryId - Query ID
   * @param {string} userId - User ID (for ownership verification)
   * @param {Object} updateData - Data to update
   * @param {string} updateData.name - New query name (optional)
   * @param {string} updateData.description - New query description (optional)
   * @returns {Promise<SavedQuery|null>} The updated saved query or null if not found
   */
  static async updateQuery(queryId, userId, updateData) {
    try {
      const savedQuery = await SavedQuery.findOne({
        where: {
          id: queryId,
          user_id: userId,
        },
      });

      if (!savedQuery) {
        return null;
      }

      const updatedQuery = await savedQuery.update(updateData);
      logger.info(`Saved query updated: ${queryId} by user: ${userId}`);

      return updatedQuery;
    } catch (error) {
      logger.error("Error updating saved query:", error);
      throw error;
    }
  }

  /**
   * Delete a saved query
   * @param {string} queryId - Query ID
   * @param {string} userId - User ID (for ownership verification)
   * @returns {Promise<boolean>} True if deleted, false if not found
   */
  static async deleteQuery(queryId, userId) {
    try {
      const deletedCount = await SavedQuery.destroy({
        where: {
          id: queryId,
          user_id: userId,
        },
      });

      if (deletedCount > 0) {
        logger.info(`Saved query deleted: ${queryId} by user: ${userId}`);
        return true;
      }

      return false;
    } catch (error) {
      logger.error("Error deleting saved query:", error);
      throw error;
    }
  }

  /**
   * Check if a query name exists for a user
   * @param {string} userId - User ID
   * @param {string} name - Query name to check
   * @param {string} excludeId - Query ID to exclude from check (for updates)
   * @returns {Promise<boolean>} True if name exists, false otherwise
   */
  static async isNameExists(userId, name, excludeId = null, scope = "general") {
    try {
      const whereClause = {
        user_id: userId,
        name: name,
        scope: scope || "general",
      };

      if (excludeId) {
        whereClause.id = {
          [Op.ne]: excludeId,
        };
      }

      const existingQuery = await SavedQuery.findOne({
        where: whereClause,
      });

      return !!existingQuery;
    } catch (error) {
      logger.error("Error checking query name existence:", error);
      throw error;
    }
  }

  /**
   * Get query statistics for a user
   * @param {string} userId - User ID
   * @returns {Promise<Object>} Query statistics
   */
  static async getUserQueryStats(userId) {
    try {
      const totalQueries = await SavedQuery.count({
        where: { user_id: userId },
      });

      const recentQueries = await SavedQuery.findAll({
        where: { user_id: userId },
        order: [["created_at", "DESC"]],
        limit: 5,
        attributes: ["id", "name", "created_at"],
      });

      return {
        totalQueries,
        recentQueries,
      };
    } catch (error) {
      logger.error("Error getting user query stats:", error);
      throw error;
    }
  }

  /**
   * Bulk delete saved queries
   * @param {Array<string>} queryIds - Array of query IDs to delete
   * @param {string} userId - User ID (for ownership verification)
   * @returns {Promise<number>} Number of deleted queries
   */
  static async bulkDeleteQueries(queryIds, userId) {
    try {
      const deletedCount = await SavedQuery.destroy({
        where: {
          id: {
            [Op.in]: queryIds,
          },
          user_id: userId,
        },
      });

      logger.info(
        `Bulk deleted ${deletedCount} saved queries for user: ${userId}`
      );
      return deletedCount;
    } catch (error) {
      logger.error("Error bulk deleting saved queries:", error);
      throw error;
    }
  }
}
