#!/usr/bin/env node

import mysql from "mysql2/promise";
import dotenv from "dotenv";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

// Load environment variables
dotenv.config({ path: join(dirname(fileURLToPath(import.meta.url)), "../.env") });

async function addLocationColumn() {
  let connection;
  try {
    console.log("🔧 Adding location column to user_login_history...");

    connection = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: parseInt(process.env.DB_PORT) || 3399,
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "pdpsipa2025",
      database: process.env.DB_NAME || "v3_next",
    });

    const [rows] = await connection.execute(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'user_login_history' AND COLUMN_NAME = 'location'`,
      [process.env.DB_NAME || "v3_next"],
    );

    if (rows.length === 0) {
      await connection.execute(
        `ALTER TABLE user_login_history ADD COLUMN location VARCHAR(255) NULL COMMENT 'Resolved geolocation string (e.g., City, Region, CC)' AFTER user_agent`,
      );
      console.log("✅ Added column user_login_history.location");
    } else {
      console.log("ℹ️ Column user_login_history.location already exists");
    }

    await connection.end();
    console.log("✅ Migration completed");
    process.exit(0);
  } catch (error) {
    console.error("❌ Failed to add location column:", error.message);
    process.exit(1);
  } finally {
    if (connection) await connection.end().catch(() => {});
  }
}

addLocationColumn();
