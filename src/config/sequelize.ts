import { Sequelize } from "sequelize";
import logger from "./logger.js";

// Note: dotenv is loaded in server.ts before this module is imported

// Create Sequelize instance
let sequelize: Sequelize;

// In tests, use fast, isolated in-memory SQLite (no external DB required)
if (process.env.NODE_ENV === "test") {
  sequelize = new Sequelize({
    dialect: "sqlite",
    storage: ":memory:",
    logging: false,
    define: {
      timestamps: true,
      underscored: true,
      freezeTableName: true,
    },
  });
} else {
  // Default: MySQL configuration for development/production
  sequelize = new Sequelize(
    process.env.DB_NAME || "v3_next",
    process.env.DB_USER || "root",
    process.env.DB_PASSWORD || "pdpsipa2025",
    {
      host: process.env.DB_HOST || "localhost",
      port: parseInt(process.env.DB_PORT || "3399"),
      dialect: process.env.DB_DIALECT as any || "mysql",
      logging: (msg: string) => logger.debug(msg),
      pool: {
        max: parseInt(process.env.DB_POOL_MAX || "15"),
        min: parseInt(process.env.DB_POOL_MIN || "0"),
        acquire: 30000,
        idle: 10000,
      },
      timezone: "+07:00", // Jakarta timezone
      define: {
        timestamps: true,
        underscored: true, // Use snake_case for database columns
        freezeTableName: true,
      },
    },
  );
}

// Test database connection
export const testConnection = async (): Promise<boolean> => {
  try {
    await sequelize.authenticate();
    logger.info("✅ Database connection has been established successfully.");
    logger.info(
      `📊 Connected to MySQL database: ${process.env.DB_NAME} at ${process.env.DB_HOST}:${process.env.DB_PORT}`,
    );
    return true;
  } catch (error) {
    logger.error("❌ Unable to connect to the database:", error);
    return false;
  }
};

// Sync database (create tables if they don't exist)
export const syncDatabase = async (force = false): Promise<boolean> => {
  try {
    // Import models to ensure they are registered with Sequelize
    await import("../models/index.js");

    await sequelize.sync({ force });
    logger.info(
      force ? "🔄 Database synced (tables recreated)" : "✅ Database synced successfully",
    );
    return true;
  } catch (error) {
    logger.error("❌ Error syncing database:", error);
    return false;
  }
};

export default sequelize;