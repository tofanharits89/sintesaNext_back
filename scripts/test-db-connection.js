#!/usr/bin/env node

import mysql from "mysql2/promise";
import dotenv from "dotenv";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
dotenv.config({ path: join(__dirname, "../.env") });

async function testDatabaseConnection() {
  let connection;

  try {
    console.log("🔍 Testing database connection...");
    console.log(`📍 Host: ${process.env.DB_HOST || "localhost"}`);
    console.log(`📍 Port: ${process.env.DB_PORT || 3399}`);
    console.log(`📍 Database: ${process.env.DB_NAME || "v3_next"}`);
    console.log(`📍 User: ${process.env.DB_USER || "root"}`);

    connection = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: parseInt(process.env.DB_PORT) || 3399,
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "pdpsipa2025",
      database: process.env.DB_NAME || "v3_next",
    });

    console.log("✅ Database connection established successfully!");

    // Test query
    const [rows] = await connection.execute("SELECT 1 as test");
    console.log("🏓 Test query successful:", rows);

    // Check if users table exists
    const [tables] = await connection.execute("SHOW TABLES LIKE 'users'");
    if (tables.length > 0) {
      console.log("✅ Users table exists");

      // Count users
      const [userCount] = await connection.execute(
        "SELECT COUNT(*) as count FROM users"
      );
      console.log(`👥 Users in database: ${userCount[0].count}`);
    } else {
      console.log("⚠️ Users table does not exist");
    }

    // Check if saved_queries table exists
    const [savedQueriesTables] = await connection.execute(
      "SHOW TABLES LIKE 'saved_queries'"
    );
    if (savedQueriesTables.length > 0) {
      console.log("✅ saved_queries table already exists");

      // Count saved queries
      const [queryCount] = await connection.execute(
        "SELECT COUNT(*) as count FROM saved_queries"
      );
      console.log(`💾 Saved queries in database: ${queryCount[0].count}`);
    } else {
      console.log(
        "ℹ️ saved_queries table does not exist (this is expected before migration)"
      );
    }
  } catch (error) {
    console.error("❌ Database connection failed:", error.message);
    console.error("Error code:", error.code);
    console.error("Error number:", error.errno);

    if (error.code === "ECONNREFUSED") {
      console.error(
        "💡 Suggestion: Make sure MySQL server is running on the specified host and port"
      );
    } else if (error.code === "ER_ACCESS_DENIED_ERROR") {
      console.error(
        "💡 Suggestion: Check database credentials (username/password)"
      );
    } else if (error.code === "ER_BAD_DB_ERROR") {
      console.error("💡 Suggestion: Check if the database exists");
    }

    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
      console.log("🔌 Database connection closed");
    }
  }
}

testDatabaseConnection();
