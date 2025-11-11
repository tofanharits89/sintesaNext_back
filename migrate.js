#!/usr/bin/env node

/**
 * Generic Migration Runner
 * Runs all pending SQL migrations
 * Usage: npm run migrate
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

async function readSQLFile(filename) {
  const filepath = join(__dirname, "migrations", filename);
  const sql = await readFile(filepath, "utf8");
  return sql;
}

async function createMigrationsTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS migrations (
      id SERIAL PRIMARY KEY,
      filename VARCHAR(255) NOT NULL UNIQUE,
      executed_at TIMESTAMP DEFAULT NOW()
    )
  `);
}

async function getExecutedMigrations(client) {
  const result = await client.query("SELECT filename FROM migrations ORDER BY filename");
  return new Set(result.rows.map(row => row.filename));
}

async function markMigrationAsExecuted(client, filename) {
  await client.query(
    "INSERT INTO migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING",
    [filename]
  );
}

async function run() {
  let pool;
  try {
    console.log("🚀 Starting database migration...\n");
    pool = new Pool(dbConfig);
    const client = await pool.connect();

    try {
      await createMigrationsTable(client);
      const executedMigrations = await getExecutedMigrations(client);

      // Get all migration files
      const { readdir } = await import("fs/promises");
      const files = await readdir(join(__dirname, "migrations"));

      // Filter and sort migration files
      const migrationFiles = files
        .filter(f => f.match(/^\d+.*\.sql$/))
        .sort();

      console.log(`Found ${migrationFiles.length} migration file(s)\n`);

      for (const filename of migrationFiles) {
        if (executedMigrations.has(filename)) {
          console.log(`⏭️  Skipping ${filename} (already executed)`);
          continue;
        }

        console.log(`🔄 Executing ${filename}...`);

        try {
          const sql = await readSQLFile(filename);
          await client.query("BEGIN");
          await client.query(sql);
          await client.query("COMMIT");

          await markMigrationAsExecuted(client, filename);
          console.log(`✅ ${filename} executed successfully\n`);
        } catch (error) {
          await client.query("ROLLBACK");
          console.error(`❌ Failed to execute ${filename}:`, error.message);
          throw error;
        }
      }

      console.log("✨ All migrations completed successfully!");
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("\n❌ Migration failed:", error.message);
    process.exit(1);
  } finally {
    if (pool) {
      await pool.end();
      console.log("\n🔌 Database connection closed");
    }
  }
}

await run();
