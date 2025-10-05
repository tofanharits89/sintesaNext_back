import { Sequelize } from "sequelize";
import logger from "./logger.js";

// Note: dotenv is loaded in server.ts before this module is imported

// Dedicated Sequelize instance for tkd25 database
const sequelizeTKD25: Sequelize = new Sequelize(
  process.env.TKD25_DB_NAME || "tkd25",
  process.env.TKD25_DB_USER || process.env.DB_USER || "root",
  process.env.TKD25_DB_PASSWORD || process.env.DB_PASSWORD || "pdpsipa2025",
  {
    host: process.env.TKD25_DB_HOST || process.env.DB_HOST || "localhost",
    port:
      (process.env.TKD25_DB_PORT && parseInt(process.env.TKD25_DB_PORT)) ||
      (process.env.DB_PORT && parseInt(process.env.DB_PORT)) ||
      3399,
    dialect: (process.env.TKD25_DB_DIALECT || process.env.DB_DIALECT || "mysql") as any,
    logging: (msg: string) => logger.debug(msg),
    pool: { max: 5, min: 0, acquire: 30000, idle: 10000 },
    timezone: "+07:00",
    define: { timestamps: true, underscored: true, freezeTableName: true },
  },
);

export const testConnectionTKD25 = async (): Promise<boolean> => {
  try {
    await sequelizeTKD25.authenticate();
    logger.info("✅ TKD25 connection established successfully.");
    logger.info(`📊 Connected to MySQL database: ${process.env.TKD25_DB_NAME || "tkd25"}`);
    return true;
  } catch (error) {
    logger.error("❌ Unable to connect to the TKD25 database:", error);
    return false;
  }
};

export default sequelizeTKD25;