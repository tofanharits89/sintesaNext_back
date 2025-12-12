import { existsSync, readFileSync } from "fs";
import { dirname, join, isAbsolute } from "path";
import { fileURLToPath } from "url";
import { Sequelize } from "sequelize";
import logger from "./logger.js";
import { config } from "./index.js";
import {
  createSequelizeConnection,
  testConnection,
  createHealthCheck,
  DATABASE_PATTERNS,
  parsePort,
} from "./databaseConnections.js";
import { QueryTypes } from "sequelize";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const DEFAULT_CA_FILES = [
  "root_sintesa_kemenkeu_go_id.crt",
  "intermediate_sintesa_kemenkeu_go_id.crt",
];

const resolveCaFiles = (): Buffer[] => {
  const envCaFiles = (process.env.DB_SSL_CA || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => (isAbsolute(p) ? p : join(process.cwd(), p)));

  const defaultCaFiles = DEFAULT_CA_FILES.map((file) => join(__dirname, "..", "..", "ssl", file));

  return [...envCaFiles, ...defaultCaFiles]
    .filter((p, idx, arr) => arr.indexOf(p) === idx) // dedupe
    .filter((p) => existsSync(p))
    .map((p) => readFileSync(p));
};

const buildDbSslOptions = () => {
  const shouldUseSSL =
    process.env.DB_SSL === "true" ||
    (process.env.DB_SSL !== "false" && process.env.NODE_ENV === "production");

  if (!shouldUseSSL) return false;

  const ca = resolveCaFiles();
  const sslConfig: any = { rejectUnauthorized: true };

  if (ca.length > 0) {
    sslConfig.ca = ca;
  } else {
    logger.warn("DB_SSL enabled but no CA bundle found; relying on system trust store");
  }

  return sslConfig;
};

// Create Sequelize instance
let sequelize: Sequelize;

// In tests, use fast, isolated in-memory SQLite (no external DB required)
if (process.env.NODE_ENV === "test") {
  sequelize = new Sequelize({
    dialect: "sqlite",
    storage: ":memory:",
    logging: false,
    define: DATABASE_PATTERNS.DEFINE_OPTIONS,
  });
} else {
  // Use centralized configuration with environment variable fallbacks
  // Main database - PostgreSQL optimized for high-traffic application
  const dbConfig = {
    name: process.env.DB_NAME || config.database.name!,
    username: process.env.DB_USER || config.database.username!,
    password: process.env.DB_PASSWORD || config.database.password!,
    host: process.env.DB_HOST || config.database.host,
    port: parsePort(process.env.DB_PORT, config.database.port),
    dialect: "postgres", // PostgreSQL-only
    pool: DATABASE_PATTERNS.HIGH_TRAFFIC_POOL,
    dialectOptions: {
      // PostgreSQL-specific for main application
      connectTimeout: DATABASE_PATTERNS.CONNECTION_TIMEOUT,
      tcp_keepalives_idle: 600,
      tcp_keepalives_interval: 30,
      tcp_keepalives_count: 3,
      // SSL configuration (check DB_SSL env var or default to production setting)
<<<<<<< HEAD
      ssl:
        process.env.DB_SSL === "true"
          ? { rejectUnauthorized: false }
          : process.env.DB_SSL === "false"
            ? false
            : process.env.NODE_ENV === "production"
              ? { rejectUnauthorized: false }
              : false,
=======
      ssl: buildDbSslOptions(),
>>>>>>> 0f517424f9f4d936789853c80950c1d14ac1c74c
    },
  };

  sequelize = createSequelizeConnection(dbConfig);
}

// Test database connection
export const testMainConnection = async (): Promise<boolean> => {
  return await testConnection(
    sequelize,
    "PostgreSQL",
    `${process.env.DB_NAME || config.database.name} at ${process.env.DB_HOST || config.database.host}:${process.env.DB_PORT || config.database.port}`,
  );
};

// Create health check instance for main database
const mainDbHealthCheck = createHealthCheck(sequelize, "Main");

// Sync database (create tables if they don't exist)
export const syncDatabase = async (force = false): Promise<boolean> => {
  try {
    // Ensure connection is healthy before syncing
    const isHealthy = await mainDbHealthCheck.ensureHealthy();
    if (!isHealthy) {
      return false;
    }

    // Import models to ensure they are registered with Sequelize
    await import("../models/index.js");

    await sequelize.sync({ force });
    logger.info(
      force ? "🔄 Database synced (tables recreated)" : "✅ Database synced successfully",
    );
    return true;
  } catch (error: any) {
    // Don't log the error here - let the caller decide how to handle it
    // This is useful for read-only databases or restricted environments
    return false;
  }
};

// Export connection health check for use in routes/middleware
export { mainDbHealthCheck };

// ============================================================================
// NADINE DATABASE CONNECTION (Separate instance)
// ============================================================================

let sequelizeNadine: Sequelize;

if (process.env.NODE_ENV === "test") {
  sequelizeNadine = new Sequelize({
    dialect: "sqlite",
    storage: ":memory:",
    logging: false,
    define: DATABASE_PATTERNS.DEFINE_OPTIONS,
  });
} else {
  const nadineDbConfig = {
    name: process.env.NADINE_DB_NAME || "data_nadine",
    username: process.env.NADINE_DB_USER || config.database.username!,
    password: process.env.NADINE_DB_PASSWORD || config.database.password!,
    host: process.env.NADINE_DB_HOST || config.database.host,
    port: parsePort(process.env.NADINE_DB_PORT, config.database.port),
    dialect: "postgres",
    pool: DATABASE_PATTERNS.DEFAULT_POOL,
    dialectOptions: {
      connectTimeout: DATABASE_PATTERNS.CONNECTION_TIMEOUT,
      tcp_keepalives_idle: 600,
      tcp_keepalives_interval: 30,
      tcp_keepalives_count: 3,
      ssl:
        process.env.DB_SSL === "true"
          ? { rejectUnauthorized: false }
          : process.env.DB_SSL === "false"
            ? false
            : process.env.NODE_ENV === "production"
              ? { rejectUnauthorized: false }
              : false,
    },
  };

  sequelizeNadine = createSequelizeConnection(nadineDbConfig);
}

// Test Nadine database connection
export const testNadineConnection = async (): Promise<boolean> => {
  return await testConnection(
    sequelizeNadine,
    "PostgreSQL (Nadine)",
    `${process.env.NADINE_DB_NAME || "data_nadine"} at ${process.env.NADINE_DB_HOST || config.database.host}:${process.env.NADINE_DB_PORT || config.database.port}`,
  );
};

// Create health check instance for Nadine database
const nadineDbHealthCheck = createHealthCheck(sequelizeNadine, "Nadine");

// Sync Nadine database
export const syncNadineDatabase = async (force = false): Promise<boolean> => {
  try {
    const isHealthy = await nadineDbHealthCheck.ensureHealthy();
    if (!isHealthy) {
      return false;
    }

    // Import Nadine models to ensure they are registered with sequelizeNadine
    const { default: TokenNadine } = await import("../models/Token-nadine.js");
    const { default: SettingNadine } = await import("../models/Setting-nadine.js");

    // Skip sync for Nadine DB - tables already exist in production and may have data incompatible with model constraints
    logger.info("ℹ️ Nadine Database sync skipped (using existing schema)");

    // Debug schema: list columns in tokens table
    try {
      const cols: any[] = (await sequelizeNadine.query(
        `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tokens' ORDER BY ordinal_position`,
        { type: QueryTypes.SELECT },
      )) as any[];
      logger.debug("Nadine tokens table columns:", cols);
    } catch (e) {
      logger.debug("Failed to list Nadine tokens table columns:", { error: (e as Error).message });
    }
    return true;
  } catch (error: any) {
    logger.error(`❌ Failed to check Nadine database: ${error.message}`);
    return false;
  }
};

export { nadineDbHealthCheck, sequelizeNadine };

export default sequelize;
