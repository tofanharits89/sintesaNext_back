#!/usr/bin/env node

import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
dotenv.config({ path: join(__dirname, '../.env') });

async function checkUsersTable() {
  let connection;
  
  try {
    console.log('🔍 Checking users table structure...');
    
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT) || 3399,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || 'pdpsipa2025',
      database: process.env.DB_NAME || 'v3_next'
    });
    
    console.log('✅ Database connection established');
    
    // Describe users table
    const [columns] = await connection.execute('DESCRIBE users');
    console.log('📊 Users table structure:');
    columns.forEach(col => {
      console.log(`   ${col.Field}: ${col.Type} ${col.Null === 'NO' ? 'NOT NULL' : 'NULL'} ${col.Key} ${col.Default || ''} ${col.Extra || ''}`);
    });
    
    // Show create table statement
    const [createTable] = await connection.execute('SHOW CREATE TABLE users');
    console.log('\n📝 CREATE TABLE statement:');
    console.log(createTable[0]['Create Table']);
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
      console.log('🔌 Database connection closed');
    }
  }
}

checkUsersTable();