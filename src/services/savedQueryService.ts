import { SavedQuery, User } from '../models/index.js';
import type { SavedQueryModel } from '../models/SavedQuery.js';
import { Op } from 'sequelize';
import sequelize from '../config/sequelize.js';
import logger from '../config/logger.js';

/**
 * Query data structure for creating saved queries
 */
interface QueryData {
  name: string;
  description?: string;
  reportParams: Record<string, any>;
  activeFilters: any[];
  filterValues: Record<string, any>;
  userId: string;
  scope?: string;
}

/**
 * Update data structure for updating saved queries
 */
interface UpdateData {
  name?: string;
  description?: string;
  reportParams?: Record<string, any>;
  activeFilters?: any[];
  filterValues?: Record<string, any>;
  scope?: string;
}

/**
 * Query options for retrieving saved queries
 */
interface QueryOptions {
  page?: number;
  limit?: number;
  search?: string;
  scope?: string;
}

/**
 * Pagination metadata
 */
interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/**
 * Paginated query result
 */
interface PaginatedQueryResult {
  queries: SavedQueryModel[];
  pagination: PaginationMeta;
}

/**
 * Query statistics structure
 */
interface QueryStats {
  totalQueries: number;
  recentQueries: Array<{
    id: string;
    name: string;
    created_at: Date;
  }>;
}

/**
 * SavedQueryService handles operations for saved queries
 * including CRUD operations, pagination, and statistics
 */
export class SavedQueryService {
  /**
   * Create a new saved query
   * @param queryData - The query data to save
   * @returns Promise<SavedQuery> The created saved query
   */
  static async createQuery(queryData: QueryData): Promise<SavedQueryModel> {
    try {
      const savedQuery = await SavedQuery.create({
        name: queryData.name,
        description: queryData.description,
        report_params: queryData.reportParams,
        active_filters: queryData.activeFilters,
        filter_values: queryData.filterValues,
        user_id: queryData.userId,
        scope: queryData.scope || 'general',
      });

      logger.info(`Saved query created: ${savedQuery.id} for user: ${queryData.userId}`);
      return savedQuery;
    } catch (error) {
      logger.error('Error creating saved query:', error);
      throw error;
    }
  }

  /**
   * Get saved queries for a user with pagination and search
   * @param userId - User ID
   * @param options - Query options
   * @returns Promise<PaginatedQueryResult> Paginated saved queries
   */
  static async getUserQueries(
    userId: string,
    options: QueryOptions = {}
  ): Promise<PaginatedQueryResult> {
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
        };
      }

      const { count, rows } = await SavedQuery.findAndCountAll({
        where: whereClause,
        order: [['created_at', 'DESC']],
        limit: parseInt(limit.toString()),
        offset: parseInt(offset.toString()),
      });

      return {
        queries: rows,
        pagination: {
          page: parseInt(page.toString()),
          limit: parseInt(limit.toString()),
          total: count,
          totalPages: Math.ceil(count / limit),
        },
      };
    } catch (error) {
      logger.error('Error getting user queries:', error);
      throw error;
    }
  }

  /**
   * Get a single saved query by ID
   * @param queryId - Query ID
   * @param userId - User ID (for ownership verification)
   * @returns Promise<SavedQuery|null> The saved query or null if not found
   */
  static async getQueryById(queryId: string, userId: string): Promise<SavedQueryModel | null> {
    try {
      const savedQuery = await SavedQuery.findOne({
        where: {
          id: queryId,
          user_id: userId,
        },
      });

      return savedQuery;
    } catch (error) {
      logger.error('Error getting saved query by ID:', error);
      throw error;
    }
  }

  /**
   * Update a saved query
   * @param queryId - Query ID
   * @param userId - User ID (for ownership verification)
   * @param updateData - Data to update
   * @returns Promise<SavedQuery|null> The updated saved query or null if not found
   */
  static async updateQuery(
    queryId: string,
    userId: string,
    updateData: UpdateData
  ): Promise<SavedQueryModel | null> {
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
      logger.error('Error updating saved query:', error);
      throw error;
    }
  }

  /**
   * Delete a saved query
   * @param queryId - Query ID
   * @param userId - User ID (for ownership verification)
   * @returns Promise<boolean> True if deleted, false if not found
   */
  static async deleteQuery(queryId: string, userId: string): Promise<boolean> {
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
      logger.error('Error deleting saved query:', error);
      throw error;
    }
  }

  /**
   * Check if a query name exists for a user
   * @param userId - User ID
   * @param name - Query name to check
   * @param excludeId - Query ID to exclude from check (for updates)
   * @param scope - Query scope
   * @returns Promise<boolean> True if name exists, false otherwise
   */
  static async isNameExists(
    userId: string,
    name: string,
    excludeId: string | null = null,
    scope: string = 'general'
  ): Promise<boolean> {
    try {
      const whereClause: any = {
        user_id: userId,
        name: name,
        scope: scope || 'general',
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
      logger.error('Error checking query name existence:', error);
      throw error;
    }
  }

  /**
   * Get query statistics for a user
   * @param userId - User ID
   * @returns Promise<QueryStats> Query statistics
   */
  static async getUserQueryStats(userId: string): Promise<QueryStats> {
    try {
      const totalQueries = await SavedQuery.count({
        where: { user_id: userId },
      });

      const recentQueries = await SavedQuery.findAll({
        where: { user_id: userId },
        order: [['created_at', 'DESC']],
        limit: 5,
        attributes: ['id', 'name', 'created_at'],
      });

      return {
        totalQueries,
        recentQueries: recentQueries.map((query) => ({
          id: query.id,
          name: query.name,
          created_at: query.created_at,
        })),
      };
    } catch (error) {
      logger.error('Error getting user query stats:', error);
      throw error;
    }
  }

  /**
   * Bulk delete saved queries
   * @param queryIds - Array of query IDs to delete
   * @param userId - User ID (for ownership verification)
   * @returns Promise<number> Number of deleted queries
   */
  static async bulkDeleteQueries(queryIds: string[], userId: string): Promise<number> {
    try {
      const deletedCount = await SavedQuery.destroy({
        where: {
          id: {
            [Op.in]: queryIds,
          },
          user_id: userId,
        },
      });

      logger.info(`Bulk deleted ${deletedCount} saved queries for user: ${userId}`);
      return deletedCount;
    } catch (error) {
      logger.error('Error bulk deleting saved queries:', error);
      throw error;
    }
  }
}

export {
  type QueryData,
  type UpdateData,
  type QueryOptions,
  type PaginationMeta,
  type PaginatedQueryResult,
  type QueryStats,
};