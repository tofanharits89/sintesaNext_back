#!/usr/bin/env node

import { readFile } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
dotenv.config({ path: join(__dirname, '../.env') });

/**
 * Execute saved queries migration
 */
async function runSavedQueriesMigration() {
  let connection;
  
  try {
    process.stdout.write('🚀 Starting saved queries database migration...\n');
    
    // Create database connection
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT) || 3399,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || 'pdpsipa2025',
      database: process.env.DB_NAME || 'v3_next',
      multipleStatements: true
    });
    
    process.stdout.write('✅ Database connection established\n');
    
    // Read migration file
    const migrationPath = join(__dirname, '../migrations/004-create-saved-queries-table.sql');
    const migrationSQL = await readFile(migrationPath, 'utf8');
    
    process.stdout.write('📄 Migration file loaded successfully\n');
    
    // Execute migration
    process.stdout.write('⚡ Executing migration...\n');
    await connection.execute(migrationSQL);
    
    process.stdout.write('✅ Saved queries migration completed successfully!\n');
    process.stdout.write('📊 Database schema updated with saved_queries table\n');
    process.stdout.write('🔧 Created indexes for performance optimization\n');
    process.stdout.write('🔗 Added foreign key relationship to users table\n');
    process.stdout.write('⏰ Created trigger for updated_at timestamp\n');
    process.stdout.write('📝 Inserted sample data for testing\n');
    
  } catch (error) {
    process.stderr.write(`❌ Migration failed: ${error.message}\n`);
    process.stderr.write(`Stack trace: ${error.stack}\n`);
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
      process.stdout.write('🔌 Database connection closed\n');
    }
  }
}

// Run migration if this file is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  runSavedQueriesMigration();
}

export { runSavedQueriesMigration };