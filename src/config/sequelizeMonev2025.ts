import { Sequelize } from "sequelize";
import logger from "./logger.js";

// Note: dotenv is loaded in server.ts before this module is imported

// Dedicated Sequelize instance for monev2025 database
const sequelizeMonev2025: Sequelize = new Sequelize(
  process.env.MONEV_DB_NAME || process.env.MONEV2025_DB_NAME || "monev2025",
  process.env.MONEV_DB_USER || process.env.MONEV2025_DB_USER || process.env.DB_USER || "root",
  process.env.MONEV_DB_PASSWORD ||
    process.env.MONEV2025_DB_PASSWORD ||
    process.env.DB_PASSWORD ||
    "pdpsipa2025",
  {
    host:
      process.env.MONEV_DB_HOST ||
      process.env.MONEV2025_DB_HOST ||
      process.env.DB_HOST ||
      "localhost",
    port:
      (process.env.MONEV_DB_PORT && parseInt(process.env.MONEV_DB_PORT)) ||
      (process.env.MONEV2025_DB_PORT && parseInt(process.env.MONEV2025_DB_PORT)) ||
      (process.env.DB_PORT && parseInt(process.env.DB_PORT)) ||
      3399,
    dialect:
      (process.env.MONEV_DB_DIALECT ||
      process.env.MONEV2025_DB_DIALECT ||
      process.env.DB_DIALECT ||
      "mysql") as any,
    logging: (msg: string) => logger.debug(msg),
    pool: { max: 5, min: 0, acquire: 30000, idle: 10000 },
    timezone: "+07:00",
    define: { timestamps: true, underscored: true, freezeTableName: true },
  },
);

export const testConnectionMonev2025 = async (): Promise<boolean> => {
  try {
    await sequelizeMonev2025.authenticate();
    logger.info("✅ monev2025 connection established successfully.");
    logger.info(
      `📊 Connected to MySQL database: ${process.env.MONEV_DB_NAME || process.env.MONEV2025_DB_NAME || "monev2025"}`,
    );
    return true;
  } catch (error) {
    logger.error("❌ Unable to connect to the monev2025 database:", error);
    return false;
  }
};

export default sequelizeMonev2025;