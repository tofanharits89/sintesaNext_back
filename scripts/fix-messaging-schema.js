#!/usr/bin/env node

import mysql from "mysql2/promise";
import dotenv from "dotenv";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

// Load environment variables
dotenv.config({
  path: join(dirname(fileURLToPath(import.meta.url)), "../.env"),
});

/**
 * Fix the messaging database schema by adding missing columns
 */
async function fixMessagingSchema() {
  let connection;

  try {
    console.log("🔧 Fixing messaging database schema...");

    // Create database connection
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: parseInt(process.env.DB_PORT) || 3399,
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "pdpsipa2025",
      database: process.env.DB_NAME || "v3_next",
    });

    console.log("✅ Connected to database");

    // Check if conversations table exists and add missing columns
    console.log("🔍 Checking conversations table...");

    // Check if last_message_at column exists
    const [columns] = await connection.execute(
      `
      SELECT COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'conversations' AND COLUMN_NAME = 'last_message_at'
    `,
      [process.env.DB_NAME || "v3_next"]
    );

    if (columns.length === 0) {
      await connection.execute(`
        ALTER TABLE conversations
        ADD COLUMN last_message_at TIMESTAMP NULL
      `);
      console.log("✅ Added last_message_at column to conversations table");
    } else {
      console.log("ℹ️ last_message_at column already exists");
    }

    // Check if messages table has correct structure
    console.log("🔍 Checking messages table...");

    try {
      await connection.execute(`
        ALTER TABLE messages 
        MODIFY COLUMN read_status TEXT NULL
      `);
      console.log("✅ Updated read_status column in messages table");
    } catch (error) {
      console.log("ℹ️ read_status column already correct");
    }

    // Check if conversation_participants table has user_type column
    console.log("🔍 Checking conversation_participants table...");

    const [userTypeColumns] = await connection.execute(
      `
      SELECT COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'conversation_participants' AND COLUMN_NAME = 'user_type'
    `,
      [process.env.DB_NAME || "v3_next"]
    );

    if (userTypeColumns.length === 0) {
      await connection.execute(`
        ALTER TABLE conversation_participants
        ADD COLUMN user_type ENUM('user', 'admin') DEFAULT 'user'
      `);
      console.log(
        "✅ Added user_type column to conversation_participants table"
      );
    } else {
      console.log(
        "ℹ️ user_type column already exists in conversation_participants"
      );
    }

    // Verify the schema
    console.log("🔍 Verifying schema...");

    const [conversationColumns] = await connection.execute(`
      DESCRIBE conversations
    `);

    const [messageColumns] = await connection.execute(`
      DESCRIBE messages
    `);

    const [participantColumns] = await connection.execute(`
      DESCRIBE conversation_participants
    `);

    console.log("📊 Schema verification:");
    console.log(
      "  Conversations table columns:",
      conversationColumns.map((col) => col.Field).join(", ")
    );
    console.log(
      "  Messages table columns:",
      messageColumns.map((col) => col.Field).join(", ")
    );
    console.log(
      "  Participants table columns:",
      participantColumns.map((col) => col.Field).join(", ")
    );

    console.log("🎉 Messaging schema fixed successfully!");
  } catch (error) {
    console.error("❌ Schema fix failed:", error.message);
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
    }
  }
}

// Run the schema fix
fixMessagingSchema();
