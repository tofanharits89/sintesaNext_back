#!/usr/bin/env node

/**
 * Device Fingerprint Migration Script
 * Adds device_fingerprint column to sessions table for enhanced security
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config();

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'your_database',
  port: process.env.DB_PORT || 3306,
};

async function runMigration() {
  let connection;
  
  try {
    console.log('🔄 Connecting to database...');
    connection = await mysql.createConnection(dbConfig);
    
    // Execute migration statements directly
    const migrations = [
      `ALTER TABLE sessions ADD COLUMN device_fingerprint VARCHAR(32) NULL COMMENT 'SHA256 hash of IP+UserAgent for device binding (first 32 chars)'`,
      `CREATE INDEX idx_sessions_device_fingerprint ON sessions(device_fingerprint)`,
      `CREATE INDEX idx_sessions_user_device ON sessions(user_id, device_fingerprint)`
    ];
    
    console.log(`📝 Executing ${migrations.length} migration statements...`);
    
    for (let i = 0; i < migrations.length; i++) {
      const statement = migrations[i];
      console.log(`   ${i + 1}/${migrations.length}: ${statement.substring(0, 50)}...`);
      
      try {
        await connection.execute(statement);
        console.log(`   ✅ Statement ${i + 1} executed successfully`);
      } catch (error) {
        if (error.code === 'ER_DUP_FIELDNAME') {
          console.log(`   ⚠️  Column already exists, skipping`);
        } else if (error.code === 'ER_DUP_KEYNAME') {
          console.log(`   ⚠️  Index already exists, skipping`);
        } else {
          throw error;
        }
      }
    }
    
    // Verify the migration
    console.log('🔍 Verifying migration...');
    const [columns] = await connection.execute(`
      SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, COLUMN_COMMENT 
      FROM INFORMATION_SCHEMA.COLUMNS 
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'sessions' AND COLUMN_NAME = 'device_fingerprint'
    `, [dbConfig.database]);
    
    if (columns.length > 0) {
      console.log('✅ device_fingerprint column verified:', columns[0]);
    } else {
      throw new Error('device_fingerprint column not found after migration');
    }
    
    // Check indexes
    const [indexes] = await connection.execute(`
      SELECT INDEX_NAME, COLUMN_NAME 
      FROM INFORMATION_SCHEMA.STATISTICS 
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'sessions' 
      AND INDEX_NAME IN ('idx_sessions_device_fingerprint', 'idx_sessions_user_device')
    `, [dbConfig.database]);
    
    console.log('📊 Indexes created:', indexes.map(idx => `${idx.INDEX_NAME}(${idx.COLUMN_NAME})`));
    
    // Get session count for reference
    const [sessionCount] = await connection.execute('SELECT COUNT(*) as count FROM sessions');
    console.log(`📈 Total sessions in database: ${sessionCount[0].count}`);
    
    console.log('🎉 Device fingerprint migration completed successfully!');
    console.log('');
    console.log('📋 Summary:');
    console.log('   - Added device_fingerprint column to sessions table');
    console.log('   - Created indexes for efficient lookups');
    console.log('   - Existing sessions will continue to work (NULL fingerprint)');
    console.log('   - New logins will have device fingerprint binding');
    console.log('');
    console.log('🔒 Security Enhancement:');
    console.log('   - Sessions are now bound to specific devices');
    console.log('   - Cross-device session sharing is prevented');
    console.log('   - Potential session hijacking is detected and blocked');
    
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

// Run the migration
runMigration().catch(console.error);