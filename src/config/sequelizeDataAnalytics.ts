import { Sequelize } from "sequelize";
import logger from "./logger.js";

// Note: dotenv is loaded in server.ts before this module is imported

// Dedicated Sequelize instance for data_analytics database (supplier analytics)
const sequelizeDataAnalytics: Sequelize = new Sequelize(
  process.env.SUPPLIER_DB_NAME || process.env.DATA_ANALYTICS_DB_NAME || "data_analytics",
  process.env.SUPPLIER_DB_USER || process.env.DATA_ANALYTICS_DB_USER || process.env.DB_USER || "root",
  process.env.SUPPLIER_DB_PASSWORD || process.env.DATA_ANALYTICS_DB_PASSWORD || process.env.DB_PASSWORD || "pdpsipa2025",
  {
    host:
      process.env.SUPPLIER_DB_HOST ||
      process.env.DATA_ANALYTICS_DB_HOST ||
      process.env.DB_HOST ||
      "localhost",
    port:
      (process.env.SUPPLIER_DB_PORT && parseInt(process.env.SUPPLIER_DB_PORT)) ||
      (process.env.DATA_ANALYTICS_DB_PORT && parseInt(process.env.DATA_ANALYTICS_DB_PORT)) ||
      (process.env.DB_PORT && parseInt(process.env.DB_PORT)) ||
      3399,
    dialect: (process.env.SUPPLIER_DB_DIALECT || process.env.DATA_ANALYTICS_DB_DIALECT || process.env.DB_DIALECT || "mysql") as any,
    logging: (msg: string) => logger.debug(msg),
    pool: { max: 5, min: 0, acquire: 30000, idle: 10000 },
    timezone: "+07:00",
    define: { timestamps: false, underscored: true, freezeTableName: true },
  },
);

export const testConnectionSupplier = async (): Promise<boolean> => {
  try {
    await sequelizeDataAnalytics.authenticate();
    logger.info("✅ data_analytics connection established successfully.");
    return true;
  } catch (error) {
    logger.error("❌ Unable to connect to the data_analytics database:", error);
    return false;
  }
};

export default sequelizeDataAnalytics;
