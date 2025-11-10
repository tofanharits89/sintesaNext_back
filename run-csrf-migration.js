#!/usr/bin/env node

/**
 * Run only the CSRF token version migration
 * Usage: node run-csrf-migration.js
 */

import { readFile } from "fs/promises";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import pg from "pg";
import dotenv from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load .env.local first, then .env as fallback
dotenv.config({ path: join(__dirname, ".env.local") });
dotenv.config();

const { Pool } = pg;

const dbConfig = {
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: Number(process.env.DB_PORT || 5432),
};

async function run() {
  let pool;
  try {
    console.log("🚀 Running CSRF token version migration...\n");
    pool = new Pool(dbConfig);
    const client = await pool.connect();

    try {
      // Read the migration file
      const sql = await readFile(
        join(__dirname, "migrations", "018-add-csrf-token-version.sql"),
        "utf8"
      );

      console.log("🔄 Executing migration...\n");
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("COMMIT");

      console.log("✅ Migration executed successfully!\n");

      // Verify the column was added
      const result = await client.query(`
        SELECT column_name, data_type, is_nullable, column_default
        FROM information_schema.columns
        WHERE table_name = 'sessions' AND column_name = 'csrfTokenVersion'
      `);

      if (result.rows.length > 0) {
        console.log("📋 Column verification:");
        console.log(`  - Name: ${result.rows[0].column_name}`);
        console.log(`  - Type: ${result.rows[0].data_type}`);
        console.log(`  - Nullable: ${result.rows[0].is_nullable}`);
        console.log(`  - Default: ${result.rows[0].column_default}\n`);
      }

      console.log("✨ Migration completed successfully!");
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("\n❌ Migration failed:", error.message);
    console.error(error.stack);
    process.exit(1);
  } finally {
    if (pool) {
      await pool.end();
      console.log("\n🔌 Database connection closed");
    }
  }
}

await run();
