#!/usr/bin/env node

import { readFile } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config({ path: join(dirname(fileURLToPath(import.meta.url)), '../.env') });

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Execute SQL migration file
 */
async function runMigration() {
  let connection;
  
  try {
    console.log('🚀 Starting database migration...');
    
    // Create database connection
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT) || 3399,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || 'pdpsipa2025',
      database: process.env.DB_NAME || 'v3_next',
      multipleStatements: true
    });
    
    console.log('✅ Database connection established');
    
    // Read migration file
    const migrationPath = join(__dirname, '../migrations/001-create-messaging-tables.sql');
    const migrationSQL = await readFile(migrationPath, 'utf8');
    
    console.log('📄 Migration file loaded successfully');
    
    // Execute migration
    console.log('⚡ Executing migration...');
    await connection.execute(migrationSQL);
    
    console.log('✅ Migration completed successfully!');
    console.log('📊 Database schema updated with messaging tables');
    
  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    console.error('Stack trace:', error.stack);
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
      console.log('🔌 Database connection closed');
    }
  }
}

// Run migration if this file is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  runMigration();
}

export { runMigration };