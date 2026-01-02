import { Sequelize, Options } from "sequelize";
import logger from "./logger.js";

// ============================================================================
// CENTRALIZED DATABASE CONFIGURATION
// ============================================================================

/**
 * Standard configuration patterns for all database connections
 * Optimized for PostgreSQL-only deployment
 */
export const DATABASE_PATTERNS = {
  // Jakarta timezone (UTC+7) - used across all databases
  TIMEZONE: "+07:00",

  // Standard define options (PostgreSQL-friendly)
  DEFINE_OPTIONS: {
    timestamps: true,
    underscored: true,
    freezeTableName: true,
  },

  // Connection timeouts (PostgreSQL-optimized)
  CONNECTION_TIMEOUT: 20000, // Increased for PostgreSQL
  ACQUIRE_TIMEOUT: 60000,
  IDLE_TIMEOUT: 60000,

  // PostgreSQL-optimized connection pool settings
  // Using pgBouncer-style recommendations for production
  DEFAULT_POOL: {
    max: 20, // Increased from 10 - PostgreSQL handles more connections efficiently
    min: 5, // Increased for faster response
    acquire: 60000,
    idle: 30000,
    evict: 5000, // Evict idle connections after 5 seconds
  },

  // High-traffic workload pool (main application)
  HIGH_TRAFFIC_POOL: {
    max: 25,
    min: 10,
    acquire: 60000,
    idle: 30000,
    evict: 5000,
  },

  // Analytical workload pool (complex queries)
  ANALYTICAL_POOL: {
    max: 15, // Analytical queries are long-running, need fewer concurrent connections
    min: 2,
    acquire: 120000, // Longer timeout for complex queries
    idle: 60000, // Keep connections longer
    evict: 10000,
  },

  // Minimal pool (background jobs, low concurrency)
  MINIMAL_POOL: {
    max: 10,
    min: 1,
    acquire: 60000,
    idle: 60000,
    evict: 10000,
  },
};

/**
 * Standard logger for Sequelize
 */
export const createSequelizeLogger = () => (msg: string) => logger.debug(msg);

/**
 * Type for database configuration
 */
export type DatabaseConfig = {
  name: string;
  username: string;
  password: string;
  host: string;
  port: number;
  dialect: string;
  pool?: typeof DATABASE_PATTERNS.DEFAULT_POOL;
  dialectOptions?: Record<string, any>;
  define?: typeof DATABASE_PATTERNS.DEFINE_OPTIONS;
};

/**
 * Parse port number with fallback
 */
export const parsePort = (port: string | undefined, fallback: number): number => {
  if (!port) return fallback;
  const parsed = parseInt(port);
  return isNaN(parsed) ? fallback : parsed;
};

/**
 * Create Sequelize instance with standardized options
 * Optimized for PostgreSQL
 */
export const createSequelizeConnection = (config: DatabaseConfig): Sequelize => {
  const options: Options = {
    host: config.host,
    port: config.port,
    dialect: "postgres", // PostgreSQL-only
    logging: createSequelizeLogger(),
    pool: config.pool || DATABASE_PATTERNS.DEFAULT_POOL,
    timezone: DATABASE_PATTERNS.TIMEZONE,
    define: config.define || DATABASE_PATTERNS.DEFINE_OPTIONS,
    dialectOptions: {
      // PostgreSQL-specific connection options
      connectTimeout: DATABASE_PATTERNS.CONNECTION_TIMEOUT,
      // Optimize for production PostgreSQL
      application_name: process.env.APP_NAME || "sintesa-backend",
      // Connection retry settings
      ...config.dialectOptions,
    },
    // Additional PostgreSQL optimizations
    retry: {
      match: [
        /ECONNRESET/,
        /ENOTFOUND/,
        /EHOSTUNREACH/,
        /ETIMEDOUT/,
        /ECONNREFUSED/,
        /EAI_AGAIN/,
        /SequelizeConnectionError/,
        /SequelizeConnectionRefusedError/,
        /SequelizeHostNotFoundError/,
        /SequelizeHostNotReachableError/,
        /SequelizeInvalidConnectionError/,
        /SequelizeConnectionTimedOutError/,
      ],
      max: 3, // Retry up to 3 times
      timeout: 60000, // Total timeout for all retries
    },
  };

  return new Sequelize(config.name, config.username, config.password, options);
};

/**
 * Test database connection with standardized logging
 */
export const testConnection = async (
  sequelize: Sequelize,
  databaseName: string,
  additionalInfo?: string
): Promise<boolean> => {
  try {
    await sequelize.authenticate();
    logger.info(`[Database] Connected to ${databaseName}${additionalInfo ? `: ${additionalInfo}` : ""}`);
    return true;
  } catch (error: any) {
    logger.error(`[Database] Connection failed for ${databaseName}:`, error.message);
    return false;
  }
};

/**
 * Enhanced connection health check with reconnection capability
 */
export const createHealthCheck = (sequelize: Sequelize, databaseName: string) => {
  let lastConnectionCheck = 0;
  let connectionHealthy = true;
  const CHECK_INTERVAL = 30000; // 30 seconds

  return {
    async ensureHealthy(): Promise<boolean> {
      const now = Date.now();

      // Skip if recently checked and healthy
      if (connectionHealthy && now - lastConnectionCheck < CHECK_INTERVAL) {
        return true;
      }

      try {
        // Test with a simple query
        await sequelize.query("SELECT 1", { raw: true });

        connectionHealthy = true;
        lastConnectionCheck = now;
        logger.debug(`${databaseName} connection health check passed`);
        return true;
      } catch (error: any) {
        connectionHealthy = false;
        lastConnectionCheck = now;
        logger.warn(`${databaseName} connection health check failed: ${error.message}`);

        // Try to reconnect
        try {
          await sequelize.authenticate();
          logger.info(`${databaseName} connection re-established successfully`);
          connectionHealthy = true;
          return true;
        } catch (reconnectError: any) {
          logger.error(`${databaseName} connection re-establishment failed: ${reconnectError.message}`);
          return false;
        }
      }
    },
  };
};

/**
 * Set PostgreSQL search path for cross-schema access
 */
export const setPostgresSearchPath = async (
  sequelize: Sequelize,
  schemas: string[]
): Promise<void> => {
  try {
    await sequelize.query(`SET search_path TO ${schemas.join(", ")};`);
    logger.info(`[Database] PostgreSQL search path set to: ${schemas.join(", ")}`);

    // Verify access to schemas
    await sequelize.query(`
      SELECT 1 FROM information_schema.schemata
      WHERE schema_name IN (${schemas.map(s => `'${s}'`).join(", ")})
      LIMIT 1;
    `);
    logger.info(`[Database] Verified access to schemas: ${schemas.join(", ")}`);
  } catch (error: any) {
    logger.error(`❌ Failed to set PostgreSQL search path:`, error.message);
    throw error;
  }
};
