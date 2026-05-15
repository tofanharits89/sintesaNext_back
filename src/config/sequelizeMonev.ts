import { Sequelize } from "sequelize";
import logger from "./logger.js";
import { config } from "./index.js";
import {
  createSequelizeConnection,
  testConnection,
  createHealthCheck,
  setPostgresSearchPath,
  parsePort,
  DATABASE_PATTERNS,
} from "./databaseConnections.js";

// Generate list of all monev schemas from 2014 to 2026
const monevSchemas = Array.from({ length: 13 }, (_, i) => `monev${2014 + i}`);
const fullSearchPath = [
  ...monevSchemas,
  "monev",
  "tkd",
  "dbref",
  "ikpa",
  "iku",
  "prognosis",
  "public",
  "laporan_2023",
];

// Dedicated Sequelize instance for monev database
// Contains both 'monev' and 'tkd' schemas
// Optimized for PostgreSQL with mixed workload (read-heavy with complex joins)
const MONEV_STATEMENT_TIMEOUT_MS = Number(process.env.MONEV_STATEMENT_TIMEOUT_MS || 600000); // 10 minutes
const MONEV_QUERY_TIMEOUT_MS = Number(process.env.MONEV_QUERY_TIMEOUT_MS || 600000); // 10 minutes

const sequelizeMonev: Sequelize = new Sequelize(
  process.env.MONEV_DB_NAME || process.env.TKD_DB_NAME || "monev",
  process.env.MONEV_DB_USER || process.env.TKD_DB_USER || config.database.username!,
  process.env.MONEV_DB_PASSWORD || process.env.TKD_DB_PASSWORD || config.database.password!,
  {
    host: process.env.MONEV_DB_HOST || process.env.TKD_DB_HOST || config.database.host,
    port: parsePort(process.env.MONEV_DB_PORT || process.env.TKD_DB_PORT, config.database.port),
    dialect: "postgres", // PostgreSQL-only
    logging: (msg: string) => logger.debug(msg),
    // Mixed workload = moderate concurrent connections
    pool: DATABASE_PATTERNS.ANALYTICAL_POOL,
    timezone: DATABASE_PATTERNS.TIMEZONE,
    define: { timestamps: true, underscored: true, freezeTableName: true },
    dialectOptions: {
      // PostgreSQL-specific optimizations
      connectTimeout: DATABASE_PATTERNS.CONNECTION_TIMEOUT,
      // Increase statement timeout for complex queries
      statement_timeout: MONEV_STATEMENT_TIMEOUT_MS,
      // Set query timeout to prevent hanging
      query_timeout: MONEV_QUERY_TIMEOUT_MS,
      // PostgreSQL 15+ optimized settings
      tcp_keepalives_idle: 600,
      tcp_keepalives_interval: 30,
      tcp_keepalives_count: 3,
      // Enable SSL for production (uncomment if needed)
      // ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false,
    },
    // Set search path on every new connection
    hooks: {
      beforeConnect: async (config) => {
        try {
          // We'll set this after connection is established
          logger.debug("[Database] Preparing new connection for monev database");
        } catch (error) {
          logger.error("[Database] Error in beforeConnect hook:", error);
        }
      },
      afterConnect: async (connection: any, config) => {
        try {
          // Set search path on every new connection
          await connection.query(`SET search_path TO ${fullSearchPath.join(", ")};`);
          logger.debug("[Database] Search path set for new connection");
        } catch (error) {
          logger.error("[Database] Error setting search path:", error);
        }
      },
    },
  },
);

export const testConnectionMonev2025 = async (): Promise<boolean> => {
  try {
    const dbName = process.env.MONEV_DB_NAME || "monev";
    const connectionResult = await testConnection(sequelizeMonev, "monev", dbName);

    // Set search path to include monev, tkd, and dbref schemas
    try {
      // Include all schemas: monev (main data), tkd (regional transfer), dbref (references)
      await setPostgresSearchPath(sequelizeMonev, fullSearchPath);
      logger.info(
        `[Database] monev connection established - available schemas: monev2014-monev2026, monev, tkd, dbref, prognosis, laporan_2023`,
      );
    } catch (schemaError: any) {
      logger.error("❌ Critical: Could not set up search path for schemas:", schemaError.message);

      // Try fallback with just monev and public schemas
      try {
        await setPostgresSearchPath(sequelizeMonev, ["monev", "public"]);
        logger.warn(
          "⚠️  Fallback: Using only monev schema - tkd and dbref data may not be accessible",
        );
      } catch (fallbackError: any) {
        logger.error("❌ Even fallback search path failed:", fallbackError.message);
      }
    }

    return connectionResult;
  } catch (error: any) {
    logger.error("❌ Unable to connect to the monev database:", error.message);
    return false;
  }
};

export default sequelizeMonev;

// Create health check instance for monev database
const monev2025HealthCheck = createHealthCheck(sequelizeMonev, "monev");

// Export connection health check for use in routes/middleware
export { monev2025HealthCheck };

// Enhanced connection health check for complex queries (legacy export for backward compatibility)
export async function ensureHealthyConnection(): Promise<boolean> {
  return await monev2025HealthCheck.ensureHealthy();
}
