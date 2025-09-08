#!/usr/bin/env node

import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import mysql from "mysql2/promise";
import dotenv from "dotenv";

// Load environment variables
dotenv.config({ path: join(dirname(fileURLToPath(import.meta.url)), "../.env") });

async function fixParticipantsSchema() {
  let connection;

  try {
    console.log("🔧 Starting conversation_participants schema fix...");

    // Create database connection
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: parseInt(process.env.DB_PORT) || 3399,
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "pdpsipa2025",
      database: process.env.DB_NAME || "v3_next",
      multipleStatements: true,
    });

    console.log("✅ Database connection established");

    // Read the migration SQL file
    const migrationPath = join(
      dirname(fileURLToPath(import.meta.url)),
      "../migrations/003-fix-conversation-participants-schema.sql",
    );
    const migrationSQL = readFileSync(migrationPath, "utf8");

    console.log("📄 Migration SQL loaded");

    // Execute the migration
    console.log("🚀 Executing migration...");
    await connection.execute(migrationSQL);

    console.log("✅ Migration completed successfully");

    // Verify the new structure
    console.log("\n🔍 Verifying new table structure...");
    const [columns] = await connection.execute("DESCRIBE conversation_participants");

    console.log("\n📋 Updated conversation_participants table structure:");
    columns.forEach((col) => {
      console.log(
        `  - ${col.Field}: ${col.Type} ${col.Null === "NO" ? "NOT NULL" : "NULL"} ${col.Key ? `(${col.Key})` : ""}`,
      );
    });

    // Check if data was preserved
    const [countResult] = await connection.execute(
      "SELECT COUNT(*) as count FROM conversation_participants",
    );
    console.log(`\n📊 Records in conversation_participants: ${countResult[0].count}`);

    console.log("\n✅ Schema fix completed successfully!");
  } catch (error) {
    console.error("❌ Schema fix failed:", error.message);
    console.error("Stack trace:", error.stack);
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
      console.log("🔌 Database connection closed");
    }
  }
}

// Run the fix if this file is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  fixParticipantsSchema();
}

export { fixParticipantsSchema };
