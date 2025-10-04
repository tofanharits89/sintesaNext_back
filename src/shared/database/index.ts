// Shared database utilities
// Re-export existing database configurations and utilities

// Re-export existing database configs
export { default as sequelize } from '../../config/sequelize.js';
export { default as sequelizeDataAnalytics } from '../../config/sequelizeDataAnalytics.js';
export { default as sequelizeMonev2025 } from '../../config/sequelizeMonev2025.js';
export { default as sequelizeTKD25 } from '../../config/sequelizeTKD25.js';

// Re-export database helpers
export * from '../../utils/databaseHelpers.js';
export * from '../../utils/databaseOptimization.js';
export * from '../../utils/transactionUtils.js';
