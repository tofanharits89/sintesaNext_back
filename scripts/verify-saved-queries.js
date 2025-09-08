#!/usr/bin/env node

import mysql from "mysql2/promise";
import dotenv from "dotenv";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
dotenv.config({ path: join(__dirname, "../.env") });

async function verifySavedQueries() {
  let connection;

  try {
    console.log("🔍 Verifying saved_queries table...");

    connection = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: parseInt(process.env.DB_PORT) || 3399,
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "pdpsipa2025",
      database: process.env.DB_NAME || "v3_next",
    });

    console.log("✅ Database connection established");

    // Check table structure
    const [columns] = await connection.execute("DESCRIBE saved_queries");
    console.log("\n📊 saved_queries table structure:");
    columns.forEach((col) => {
      console.log(
        `   ${col.Field}: ${col.Type} ${col.Null === "NO" ? "NOT NULL" : "NULL"} ${col.Key} ${col.Default || ""} ${col.Extra || ""}`,
      );
    });

    // Check indexes
    const [indexes] = await connection.execute("SHOW INDEX FROM saved_queries");
    console.log("\n🔧 Indexes:");
    indexes.forEach((idx) => {
      console.log(`   ${idx.Key_name}: ${idx.Column_name} (${idx.Index_type})`);
    });

    // Check foreign keys
    const [foreignKeys] = await connection.execute(`
      SELECT 
        CONSTRAINT_NAME,
        COLUMN_NAME,
        REFERENCED_TABLE_NAME,
        REFERENCED_COLUMN_NAME
      FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE 
      WHERE TABLE_NAME = 'saved_queries' 
      AND REFERENCED_TABLE_NAME IS NOT NULL
    `);
    console.log("\n🔗 Foreign Keys:");
    foreignKeys.forEach((fk) => {
      console.log(
        `   ${fk.CONSTRAINT_NAME}: ${fk.COLUMN_NAME} -> ${fk.REFERENCED_TABLE_NAME}.${fk.REFERENCED_COLUMN_NAME}`,
      );
    });

    // Check data
    const [queries] = await connection.execute(`
      SELECT 
        sq.id,
        sq.name,
        sq.description,
        u.username,
        sq.created_at
      FROM saved_queries sq
      JOIN users u ON sq.user_id = u.id
      ORDER BY sq.created_at
    `);

    console.log("\n📝 Sample Data:");
    queries.forEach((query, index) => {
      console.log(`   ${index + 1}. ${query.name} (${query.username}) - ${query.created_at}`);
      if (query.description) {
        console.log(`      Description: ${query.description}`);
      }
    });

    console.log(`\n📊 Total records: ${queries.length}`);
    console.log("✅ Verification completed successfully!");
  } catch (error) {
    console.error("❌ Verification failed:", error.message);
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
      console.log("🔌 Database connection closed");
    }
  }
}

verifySavedQueries();
