import { Sequelize } from 'sequelize';
import dotenv from 'dotenv';
import logger from './logger.js';

dotenv.config();

// Create Sequelize instance with MySQL configuration
const sequelize = new Sequelize(
  process.env.DB_NAME || 'v3_next',
  process.env.DB_USER || 'root',
  process.env.DB_PASSWORD || 'pdpsipa2025',
  {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT) || 3399,
    dialect: process.env.DB_DIALECT || 'mysql',
    logging: (msg) => logger.debug(msg),
    pool: {
      max: 5,
      min: 0,
      acquire: 30000,
      idle: 10000,
    },
    timezone: '+07:00', // Jakarta timezone
    define: {
      timestamps: true,
      underscored: true, // Use snake_case for database columns
      freezeTableName: true,
    },
  }
);

// Secondary connection for tkd25 schema
export const sequelizeTKD25 = new Sequelize(
  process.env.TKD25_DB_NAME || 'tkd25',
  process.env.TKD25_DB_USER || process.env.DB_USER || 'root',
  process.env.TKD25_DB_PASSWORD || process.env.DB_PASSWORD || 'pdpsipa2025',
  {
    host: process.env.TKD25_DB_HOST || process.env.DB_HOST || 'localhost',
    port:
      (process.env.TKD25_DB_PORT && parseInt(process.env.TKD25_DB_PORT)) ||
      (process.env.DB_PORT && parseInt(process.env.DB_PORT)) ||
      3399,
    dialect: process.env.TKD25_DB_DIALECT || process.env.DB_DIALECT || 'mysql',
    logging: (msg) => logger.debug(msg),
    pool: {
      max: 5,
      min: 0,
      acquire: 30000,
      idle: 10000,
    },
    timezone: '+07:00',
    define: {
      timestamps: true,
      underscored: true,
      freezeTableName: true,
    },
  }
);

// Test database connection
export const testConnection = async () => {
  try {
    await sequelize.authenticate();
    logger.info('✅ Database connection has been established successfully.');
    logger.info(`📊 Connected to MySQL database: ${process.env.DB_NAME} at ${process.env.DB_HOST}:${process.env.DB_PORT}`);
    return true;
  } catch (error) {
    logger.error('❌ Unable to connect to the database:', error);
    return false;
  }
};

// Sync database (create tables if they don't exist)
export const syncDatabase = async (force = false) => {
  try {
    // Import models to ensure they are registered with Sequelize
    await import('../models/index.js');
    
    await sequelize.sync({ force });
    logger.info(force ? '🔄 Database synced (tables recreated)' : '✅ Database synced successfully');
    return true;
  } catch (error) {
    logger.error('❌ Error syncing database:', error);
    return false;
  }
};

export default sequelize;
