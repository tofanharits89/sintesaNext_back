// TypeScript shim for SavedQueryService that re-exports the existing JS implementation
// This preserves runtime behavior while enabling TS-aware imports
import { SavedQuery, User } from '../../../models/index.js';
import { Op } from "sequelize";
import sequelize from '../../../config/sequelize.js';
import logger from '../../../config/logger.js';

/**
 * SavedQueryService - TypeScript implementation mirroring savedQueryService.js
 * Behavior: unchanged. Import specifiers use ".js" to comply with NodeNext ESM at runtime.
 */
export class SavedQueryService {
  /**
   * Create a new saved query
   * @param queryData Query data to save
   * @returns The created saved query
   */
  static async createQuery(queryData: any): Promise<any> {
    try {
      const savedQuery = await (SavedQuery as any).create({
        name: queryData.name,
        description: queryData.description,
        report_params: queryData.reportParams,
        active_filters: queryData.activeFilters,
        filter_values: queryData.filterValues,
        user_id: queryData.userId,
        scope: queryData.scope || "general",
      });

      logger.info(`Saved query created: ${savedQuery.id} for user: ${queryData.userId}`);
      return savedQuery;
    } catch (error: any) {
      logger.error("Error creating saved query:", error);
      throw error;
    }
  }

  /**
   * Get saved queries for a user with pagination and search
   */
  static async getUserQueries(userId: string, options: any = {}): Promise<any> {
    try {
      const { page = 1, limit = 20, search, scope } = options;
      const offset = (page - 1) * limit;

      const whereClause: any = {
        user_id: userId,
      };

      if (scope) {
        whereClause.scope = scope;
      }

      if (search) {
        whereClause.name = {
          [Op.like]: `%${search}%`,
        } as any;
      }

      const { count, rows } = await (SavedQuery as any).findAndCountAll({
        where: whereClause,
        order: [["created_at", "DESC"]],
        limit: Number(limit),
        offset: Number(offset),
      });

      return {
        queries: rows,
        pagination: {
          page: Number(page),
          limit: Number(limit),
          total: count,
          totalPages: Math.ceil(count / Number(limit)),
        },
      };
    } catch (error: any) {
      logger.error("Error getting user queries:", error);
      throw error;
    }
  }

  /**
   * Get a single saved query by ID
   */
  static async getQueryById(queryId: string, userId: string): Promise<any | null> {
    try {
      const savedQuery = await (SavedQuery as any).findOne({
        where: {
          id: queryId,
          user_id: userId,
        },
      });

      return savedQuery;
    } catch (error: any) {
      logger.error("Error getting saved query by ID:", error);
      throw error;
    }
  }

  /**
   * Update a saved query
   */
  static async updateQuery(queryId: string, userId: string, updateData: any): Promise<any | null> {
    try {
      const savedQuery = await (SavedQuery as any).findOne({
        where: {
          id: queryId,
          user_id: userId,
        },
      });

      if (!savedQuery) {
        return null;
      }

      const updatedQuery = await (savedQuery as any).update(updateData);
      logger.info(`Saved query updated: ${queryId} by user: ${userId}`);

      return updatedQuery;
    } catch (error: any) {
      logger.error("Error updating saved query:", error);
      throw error;
    }
  }

  /**
   * Delete a saved query
   */
  static async deleteQuery(queryId: string, userId: string): Promise<boolean> {
    try {
      const deletedCount = await (SavedQuery as any).destroy({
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
    } catch (error: any) {
      logger.error("Error deleting saved query:", error);
      throw error;
    }
  }

  /**
   * Check if a query name exists for a user
   */
  static async isNameExists(
    userId: string,
    name: string,
    excludeId: string | null = null,
    scope: string = "general",
  ): Promise<boolean> {
    try {
      const whereClause: any = {
        user_id: userId,
        name: name,
        scope: scope || "general",
      };

      if (excludeId) {
        whereClause.id = {
          [Op.ne]: excludeId,
        } as any;
      }

      const existingQuery = await (SavedQuery as any).findOne({
        where: whereClause,
      });

      return !!existingQuery;
    } catch (error: any) {
      logger.error("Error checking query name existence:", error);
      throw error;
    }
  }

  /**
   * Get query statistics for a user
   */
  static async getUserQueryStats(userId: string): Promise<any> {
    try {
      const totalQueries = await (SavedQuery as any).count({
        where: { user_id: userId },
      });

      const recentQueries = await (SavedQuery as any).findAll({
        where: { user_id: userId },
        order: [["created_at", "DESC"]],
        limit: 5,
        attributes: ["id", "name", "created_at"],
      });

      return {
        totalQueries,
        recentQueries,
      };
    } catch (error: any) {
      logger.error("Error getting user query stats:", error);
      throw error;
    }
  }

  /**
   * Bulk delete saved queries
   */
  static async bulkDeleteQueries(queryIds: string[], userId: string): Promise<number> {
    try {
      const deletedCount = await (SavedQuery as any).destroy({
        where: {
          id: {
            [Op.in]: queryIds,
          },
          user_id: userId,
        },
      });

      logger.info(`Bulk deleted ${deletedCount} saved queries for user: ${userId}`);
      return deletedCount;
    } catch (error: any) {
      logger.error("Error bulk deleting saved queries:", error);
      throw error;
    }
  }
}
