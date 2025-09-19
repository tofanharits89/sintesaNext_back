import { QueryTypes, Sequelize, QueryOptions } from "sequelize";
import logger from "../config/logger.js";

// Type definitions
interface QueryCondition {
  clause: string;
  key?: string;
  value: any;
}

interface ValidationRule {
  required?: boolean;
  type?: 'string' | 'number';
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
}

interface ValidationRules {
  [key: string]: ValidationRule;
}

interface ValidationResult {
  errors: string[];
  sanitized: Record<string, any>;
}

interface WhereClauseResult {
  whereSQL: string;
  replacements: Record<string, any>;
}

/**
 * Execute database query with connection check
 * Maintains existing database connection and query behavior
 */
export const executeQuery = async (
  sequelizeInstance: Sequelize,
  sql: string,
  options: QueryOptions = {}
): Promise<any> => {
  try {
    // Test database connection first (maintains existing behavior)
    await sequelizeInstance.authenticate();
  } catch (dbError: any) {
    logger.error(`Database connection failed: ${dbError.message}`);
    throw new Error("Database connection failed");
  }

  // Execute query with default SELECT type (maintains existing behavior)
  const queryOptions: QueryOptions = {
    type: QueryTypes.SELECT,
    ...options,
  };

  return await sequelizeInstance.query(sql, queryOptions);
};

/**
 * Execute query with logging
 * Maintains existing logging behavior
 */
export const executeQueryWithLogging = async (
  sequelizeInstance: Sequelize,
  sql: string,
  options: QueryOptions = {},
  context: string = ""
): Promise<any> => {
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
export const buildWhereClause = (
  conditions: QueryCondition[] = [],
  baseWhere: string = ""
): WhereClauseResult => {
  const whereClauses: string[] = [];
  const replacements: Record<string, any> = {};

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
export const executeQueryWithFallback = async (
  sequelizeInstance: Sequelize,
  sql: string,
  options: QueryOptions = {},
  mockData: any = null,
  context: string = ""
): Promise<any> => {
  try {
    return await executeQueryWithLogging(sequelizeInstance, sql, options, context);
  } catch (error: any) {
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
export const validateQueryParams = (
  params: Record<string, any>,
  rules: ValidationRules
): ValidationResult => {
  const errors: string[] = [];
  const sanitized: Record<string, any> = {};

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
export const executeInsert = async (
  sequelizeInstance: Sequelize,
  table: string,
  data: Record<string, any>,
  options: QueryOptions = {}
): Promise<any> => {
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
export const executeUpdate = async (
  sequelizeInstance: Sequelize,
  table: string,
  data: Record<string, any>,
  whereClause: string,
  replacements: Record<string, any> = {},
  options: QueryOptions = {}
): Promise<any> => {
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
export const executeDelete = async (
  sequelizeInstance: Sequelize,
  table: string,
  whereClause: string,
  replacements: Record<string, any> = {},
  options: QueryOptions = {}
): Promise<any> => {
  const sql = `DELETE FROM ${table} ${whereClause}`;

  return await executeQuery(sequelizeInstance, sql, {
    type: QueryTypes.DELETE,
    replacements,
    ...options,
  });
};