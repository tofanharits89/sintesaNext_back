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
      ssl: buildDbSslOptions(),
    },
  };

  sequelize = createSequelizeConnection(dbConfig);
}

// Test database connection
export const testMainConnection = async (): Promise<boolean> => {
  return await testConnection(
    sequelize,
    "PostgreSQL",
    `${process.env.DB_NAME || config.database.name} at ${process.env.DB_HOST || config.database.host}:${process.env.DB_PORT || config.database.port}`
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

export default sequelize;
