#!/usr/bin/env node

import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config({ path: join(dirname(fileURLToPath(import.meta.url)), '../.env') });

/**
 * Verify database tables and structure
 */
async function verifyDatabase() {
  let connection;
  
  try {
    console.log('🔍 Starting database verification...');
    
    // Create database connection
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT) || 3399,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || 'pdpsipa2025',
      database: process.env.DB_NAME || 'v3_next'
    });
    
    console.log('✅ Database connection established');
    
    // Check if required tables exist
    const requiredTables = ['conversations', 'message_status', 'messages', 'users'];
    const existingTables = [];
    
    for (const tableName of requiredTables) {
      const [rows] = await connection.execute(
        'SELECT COUNT(*) as count FROM information_schema.tables WHERE table_schema = ? AND table_name = ?',
        [process.env.DB_NAME || 'v3_next', tableName]
      );
      
      if (rows[0].count > 0) {
        existingTables.push(tableName);
        console.log(`✅ Table '${tableName}' exists`);
      } else {
        console.log(`❌ Table '${tableName}' does not exist`);
      }
    }
    
    // Verify messages table has new columns
    console.log('\n🔍 Checking messages table structure...');
    const [messageColumns] = await connection.execute(
      'SELECT COLUMN_NAME FROM information_schema.columns WHERE table_schema = ? AND table_name = ?',
      [process.env.DB_NAME || 'v3_next', 'messages']
    );
    
    const requiredMessageColumns = ['conversation_id', 'type', 'reply_to_id', 'is_deleted'];
    const existingMessageColumns = messageColumns.map(row => row.COLUMN_NAME);
    
    for (const columnName of requiredMessageColumns) {
      if (existingMessageColumns.includes(columnName)) {
        console.log(`✅ Column 'messages.${columnName}' exists`);
      } else {
        console.log(`❌ Column 'messages.${columnName}' does not exist`);
      }
    }
    
    // Check conversations table structure
    console.log('\n🔍 Checking conversations table structure...');
    const [conversationColumns] = await connection.execute(
      'SELECT COLUMN_NAME FROM information_schema.columns WHERE table_schema = ? AND table_name = ?',
      [process.env.DB_NAME || 'v3_next', 'conversations']
    );
    
    const requiredConversationColumns = ['id', 'participant1_id', 'participant2_id', 'created_at', 'updated_at', 'last_message_id'];
    const existingConversationColumns = conversationColumns.map(row => row.COLUMN_NAME);
    
    for (const columnName of requiredConversationColumns) {
      if (existingConversationColumns.includes(columnName)) {
        console.log(`✅ Column 'conversations.${columnName}' exists`);
      } else {
        console.log(`❌ Column 'conversations.${columnName}' does not exist`);
      }
    }
    
    // Check message_status table structure
    console.log('\n🔍 Checking message_status table structure...');
    const [statusColumns] = await connection.execute(
      'SELECT COLUMN_NAME FROM information_schema.columns WHERE table_schema = ? AND table_name = ?',
      [process.env.DB_NAME || 'v3_next', 'message_status']
    );
    
    const requiredStatusColumns = ['id', 'message_id', 'user_id', 'status', 'status_at'];
    const existingStatusColumns = statusColumns.map(row => row.COLUMN_NAME);
    
    for (const columnName of requiredStatusColumns) {
      if (existingStatusColumns.includes(columnName)) {
        console.log(`✅ Column 'message_status.${columnName}' exists`);
      } else {
        console.log(`❌ Column 'message_status.${columnName}' does not exist`);
      }
    }
    
    // Summary
    console.log('\n📊 Database Verification Summary:');
    console.log(`Tables found: ${existingTables.length}/${requiredTables.length}`);
    
    if (existingTables.length === requiredTables.length) {
      console.log('✅ All required tables exist');
    } else {
      console.log('❌ Some required tables are missing');
      process.exit(1);
    }
    
  } catch (error) {
    console.error('❌ Database verification failed:', error.message);
    console.error('Stack trace:', error.stack);
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
      console.log('🔌 Database connection closed');
    }
  }
}

// Run verification if this file is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  verifyDatabase();
}

export { verifyDatabase };