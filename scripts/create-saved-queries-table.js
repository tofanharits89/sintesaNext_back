#!/usr/bin/env node

import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
dotenv.config({ path: join(__dirname, '../.env') });

async function createSavedQueriesTable() {
  let connection;
  
  try {
    console.log('🚀 Creating saved_queries table...');
    
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT) || 3399,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || 'pdpsipa2025',
      database: process.env.DB_NAME || 'v3_next'
    });
    
    console.log('✅ Database connection established');
    
    // Create the table
    const createTableSQL = `
      CREATE TABLE IF NOT EXISTS saved_queries (
          id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin PRIMARY KEY DEFAULT (UUID()),
          name VARCHAR(255) NOT NULL,
          description TEXT,
          report_params JSON NOT NULL,
          active_filters JSON NOT NULL,
          filter_values JSON NOT NULL,
          user_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          UNIQUE KEY unique_user_query_name (user_id, name)
      )
    `;
    
    await connection.execute(createTableSQL);
    console.log('✅ saved_queries table created');
    
    // Create indexes
    const indexes = [
      'CREATE INDEX idx_saved_queries_user_id ON saved_queries(user_id)',
      'CREATE INDEX idx_saved_queries_created_at ON saved_queries(created_at DESC)',
      'CREATE INDEX idx_saved_queries_name ON saved_queries(name)'
    ];
    
    for (const indexSQL of indexes) {
      try {
        await connection.execute(indexSQL);
      } catch (error) {
        if (error.code !== 'ER_DUP_KEYNAME') {
          throw error;
        }
        // Index already exists, continue
      }
    }
    console.log('✅ Indexes created');
    
    // Create trigger (skip for now as MySQL handles ON UPDATE CURRENT_TIMESTAMP automatically)
    console.log('✅ Trigger handled by MySQL ON UPDATE CURRENT_TIMESTAMP');
    
    // Insert sample data
    const sampleDataSQL = `
      INSERT IGNORE INTO saved_queries (id, name, description, report_params, active_filters, filter_values, user_id)
      SELECT 
          'sq-sample-001' as id,
          'Sample Query - Monthly Report' as name,
          'A sample saved query for monthly financial reports' as description,
          JSON_OBJECT(
              'tahun', '2024',
              'tipeLaporan', 'bulanan',
              'pembulatan', 'ribuan'
          ) as report_params,
          JSON_ARRAY('kode_ba', 'jenis_belanja') as active_filters,
          JSON_OBJECT(
              'kode_ba', JSON_ARRAY('015', '042'),
              'jenis_belanja', JSON_ARRAY('51', '52')
          ) as filter_values,
          u.id as user_id
      FROM users u 
      WHERE u.username = 'superadmin'
      LIMIT 1
    `;
    
    await connection.execute(sampleDataSQL);
    console.log('✅ Sample data inserted');
    
    // Verify table creation
    const [tables] = await connection.execute("SHOW TABLES LIKE 'saved_queries'");
    if (tables.length > 0) {
      console.log('✅ saved_queries table verified');
      
      const [count] = await connection.execute('SELECT COUNT(*) as count FROM saved_queries');
      console.log(`📊 Sample records: ${count[0].count}`);
    }
    
    console.log('🎉 Migration completed successfully!');
    
  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    console.error('Error code:', error.code);
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
      console.log('🔌 Database connection closed');
    }
  }
}

createSavedQueriesTable();