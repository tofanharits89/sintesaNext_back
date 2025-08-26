#!/usr/bin/env node

import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
dotenv.config({ path: join(__dirname, '../.env') });

async function seedData() {
  let connection;
  
  try {
    console.log('🌱 Seeding additional saved queries...');
    
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT) || 3399,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || 'pdpsipa2025',
      database: process.env.DB_NAME || 'v3_next'
    });
    
    console.log('✅ Database connection established');
    
    // Get user IDs
    const [users] = await connection.execute('SELECT id, username FROM users LIMIT 3');
    console.log(`👥 Found ${users.length} users for seeding`);
    
    if (users.length === 0) {
      throw new Error('No users found for seeding');
    }
    
    // Insert additional sample data
    const sampleQueries = [
      {
        id: 'sq-sample-002',
        name: 'Quarterly Analysis - Capital Expenditure',
        description: 'Quarterly analysis focusing on capital expenditure trends',
        report_params: JSON.stringify({
          tahun: '2024',
          tipeLaporan: 'triwulanan',
          pembulatan: 'jutaan'
        }),
        active_filters: JSON.stringify(['kode_ba', 'jenis_belanja']),
        filter_values: JSON.stringify({
          kode_ba: ['015'],
          jenis_belanja: ['53', '54']
        }),
        user_id: users[1]?.id || users[0].id
      },
      {
        id: 'sq-sample-003',
        name: 'Regional Budget Distribution',
        description: 'Budget distribution analysis by regional offices',
        report_params: JSON.stringify({
          tahun: '2024',
          tipeLaporan: 'bulanan',
          pembulatan: 'jutaan'
        }),
        active_filters: JSON.stringify(['kode_ba', 'wilayah', 'kanwil']),
        filter_values: JSON.stringify({
          kode_ba: ['015', '042'],
          wilayah: ['31', '32', '33'],
          kanwil: ['31', '32']
        }),
        user_id: users[2]?.id || users[0].id
      }
    ];
    
    for (const query of sampleQueries) {
      const insertSQL = `
        INSERT IGNORE INTO saved_queries (id, name, description, report_params, active_filters, filter_values, user_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `;
      
      await connection.execute(insertSQL, [
        query.id,
        query.name,
        query.description,
        query.report_params,
        query.active_filters,
        query.filter_values,
        query.user_id
      ]);
      
      console.log(`✅ Inserted: ${query.name}`);
    }
    
    // Verify data
    const [count] = await connection.execute('SELECT COUNT(*) as count FROM saved_queries');
    console.log(`📊 Total saved queries: ${count[0].count}`);
    
    console.log('🎉 Seeding completed successfully!');
    
  } catch (error) {
    console.error('❌ Seeding failed:', error.message);
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
      console.log('🔌 Database connection closed');
    }
  }
}

seedData();