import { QueryTypes } from "sequelize";
import logger from "../config/logger.js";

/**
 * Execute database query with connection check
 * Maintains existing database connection and query behavior
 */
export const executeQuery = async (sequelizeInstance, sql, options = {}) => {
  try {
    // Test database connection first (maintains existing behavior)
    await sequelizeInstance.authenticate();
  } catch (dbError) {
    logger.error(`Database connection failed: ${dbError.message}`);
    throw new Error("Database connection failed");
  }

  // Execute query with default SELECT type (maintains existing behavior)
  const queryOptions = {
    type: QueryTypes.SELECT,
    ...options,
  };

  return await sequelizeInstance.query(sql, queryOptions);
};

/**
 * Execute query with logging
 * Maintains existing logging behavior
 */
export const executeQueryWithLogging = async (sequelizeInstance, sql, options = {}, context = "") => {
  const { replacements } = options;
  
  if (context) {
    logger.info(`Executing ${context} query`, replacements || {});
  }

  return await executeQuery(sequelizeInstance, sql, options);
};

/**
 * Build WHERE clause from conditions
 * Maintains existing WHERE clause building patterns
 */
export const buildWhereClause = (conditions = [], baseWhere = "") => {
  const whereClauses = [];
  const replacements = {};

  // Add base WHERE clause if provided
  if (baseWhere) {
    whereClauses.push(baseWhere);
  }

  // Process conditions
  conditions.forEach((condition) => {
    if (condition.value !== undefined && condition.value !== null && condition.value !== "") {
      whereClauses.push(condition.clause);
      if (condition.key) {
        replacements[condition.key] = condition.value;
      }
    }
  });

  const whereSQL = whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";
  
  return { whereSQL, replacements };
};

/**
 * Execute query with fallback to mock data
 * Maintains existing mock data fallback behavior
 */
export const executeQueryWithFallback = async (sequelizeInstance, sql, options = {}, mockData = null, context = "") => {
  try {
    return await executeQueryWithLogging(sequelizeInstance, sql, options, context);
  } catch (error) {
    logger.error(`Error fetching ${context}: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);

    if (mockData) {
      logger.warn(`Returning mock data for ${context} due to database error`);
      return mockData;
    }

    throw error;
  }
};

/**
 * Validate and sanitize query parameters
 * Maintains existing parameter validation patterns
 */
export const validateQueryParams = (params, rules) => {
  const errors = [];
  const sanitized = {};

  Object.entries(rules).forEach(([key, rule]) => {
    const value = params[key];

    // Required validation
    if (rule.required && (!value || String(value).trim() === "")) {
      errors.push(`${key} is required`);
      return;
    }

    // Skip further validation if not required and empty
    if (!rule.required && (!value || String(value).trim() === "")) {
      return;
    }

    // Type validation
    if (rule.type === "number") {
      const numValue = Number(value);
      if (!Number.isFinite(numValue)) {
        errors.push(`${key} must be a number`);
        return;
      }
      if (rule.min !== undefined && numValue < rule.min) {
        errors.push(`${key} must be at least ${rule.min}`);
        return;
      }
      if (rule.max !== undefined && numValue > rule.max) {
        errors.push(`${key} must be at most ${rule.max}`);
        return;
      }
      sanitized[key] = numValue;
    } else if (rule.type === "string") {
      const strValue = String(value).trim();
      if (rule.minLength && strValue.length < rule.minLength) {
        errors.push(`${key} must be at least ${rule.minLength} characters`);
        return;
      }
      if (rule.maxLength && strValue.length > rule.maxLength) {
        errors.push(`${key} must be at most ${rule.maxLength} characters`);
        return;
      }
      sanitized[key] = strValue;
    } else {
      sanitized[key] = value;
    }
  });

  return { errors, sanitized };
};

/**
 * Execute INSERT query with validation
 * Maintains existing INSERT behavior
 */
export const executeInsert = async (sequelizeInstance, table, data, options = {}) => {
  const columns = Object.keys(data);
  const values = Object.values(data);
  const placeholders = columns.map(() => "?").join(", ");

  const sql = `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${placeholders})`;

  return await executeQuery(sequelizeInstance, sql, {
    type: QueryTypes.INSERT,
    replacements: values,
    ...options,
  });
};

/**
 * Execute UPDATE query with validation
 * Maintains existing UPDATE behavior
 */
export const executeUpdate = async (sequelizeInstance, table, data, whereClause, replacements = {}, options = {}) => {
  const setClauses = Object.keys(data).map((key) => `${key} = :${key}`);
  const sql = `UPDATE ${table} SET ${setClauses.join(", ")} ${whereClause}`;

  const allReplacements = { ...data, ...replacements };

  return await executeQuery(sequelizeInstance, sql, {
    type: QueryTypes.UPDATE,
    replacements: allReplacements,
    ...options,
  });
};

/**
 * Execute DELETE query with validation
 * Maintains existing DELETE behavior
 */
export const executeDelete = async (sequelizeInstance, table, whereClause, replacements = {}, options = {}) => {
  const sql = `DELETE FROM ${table} ${whereClause}`;

  return await executeQuery(sequelizeInstance, sql, {
    type: QueryTypes.DELETE,
    replacements,
    ...options,
  });
};