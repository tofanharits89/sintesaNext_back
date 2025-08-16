#!/usr/bin/env node

import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { readFileSync } from "fs";
import mysql from "mysql2/promise";
import dotenv from "dotenv";

// Load environment variables
dotenv.config({
  path: join(dirname(fileURLToPath(import.meta.url)), "../.env"),
});

/**
 * Run the modern messaging system migration
 */
async function runMigration() {
  let connection;

  try {
    console.log("🚀 Starting modern messaging system migration...");

    // Create database connection
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: parseInt(process.env.DB_PORT) || 3399,
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "pdpsipa2025",
      database: process.env.DB_NAME || "v3_next",
      multipleStatements: true,
    });

    console.log("✅ Connected to database");

    // Execute each table creation separately
    console.log("📝 Creating conversations table...");
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS conversations (
        id VARCHAR(36) PRIMARY KEY,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        last_message_at TIMESTAMP NULL,
        INDEX idx_conversations_last_message_at (last_message_at),
        INDEX idx_conversations_created_at (created_at)
      )
    `);

    console.log("📝 Creating messages table...");
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS messages (
        id VARCHAR(36) PRIMARY KEY,
        conversation_id VARCHAR(36) NOT NULL,
        sender_id VARCHAR(36) NOT NULL,
        sender_type ENUM('user', 'admin') DEFAULT 'user',
        content TEXT NOT NULL,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        read_status TEXT,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
        FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_messages_conversation_id (conversation_id),
        INDEX idx_messages_sender_id (sender_id),
        INDEX idx_messages_timestamp (timestamp),
        INDEX idx_messages_conversation_timestamp (conversation_id, timestamp)
      )
    `);

    console.log("📝 Creating conversation_participants table...");
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS conversation_participants (
        id VARCHAR(36) PRIMARY KEY,
        conversation_id VARCHAR(36) NOT NULL,
        user_id VARCHAR(36) NOT NULL,
        user_type ENUM('user', 'admin') DEFAULT 'user',
        joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY unique_conversation_participant (conversation_id, user_id),
        INDEX idx_participants_conversation_id (conversation_id),
        INDEX idx_participants_user_id (user_id),
        INDEX idx_participants_user_type (user_type)
      )
    `);

    console.log("✅ Migration completed successfully!");

    // Verify tables were created
    console.log("🔍 Verifying tables...");

    const [conversationTables] = await connection.execute(
      "SHOW TABLES LIKE '%conversation%'"
    );
    const [messageTables] = await connection.execute(
      "SHOW TABLES LIKE '%message%'"
    );

    console.log("📊 Created tables:");
    [...conversationTables, ...messageTables].forEach((table) => {
      const tableName = Object.values(table)[0];
      console.log(`  ✓ ${tableName}`);
    });

    console.log("🎉 Modern messaging system database schema is ready!");
  } catch (error) {
    console.error("❌ Migration failed:", error.message);
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
    }
  }
}

// Run the migration
runMigration();
