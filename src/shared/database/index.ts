// Shared database utilities
// Re-export existing database configurations and utilities

// Re-export existing database configs (2-database setup)
// 1. v3_next - Main application database (users, sessions, messages, etc.)
export { default as sequelize } from '../../config/sequelize.js';

// 2. monev - Analytics and reporting database
//    Contains schemas: monev (main data), tkd (regional transfer), dbref (references)
export { default as sequelizeMonev } from '../../config/sequelizeMonev.js';

// Re-export database helpers
export * from '../../utils/databaseHelpers.js';
export * from '../../utils/databaseOptimization.js';
export * from '../../utils/transactionUtils.js';
