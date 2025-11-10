#!/usr/bin/env node

import { readFile } from "fs/promises";
import { join } from "path";
import pg from "pg";
import dotenv from "dotenv";

dotenv.config({ path: join(process.cwd(), ".env.local") });

const dbConfig = {
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: Number(process.env.DB_PORT || 5432),
};

async function run() {
  const pool = new pg.Pool(dbConfig);
  
  try {
    console.log("🔄 Running CSRF token version migration...\n");
    
    // First, check if the column exists (any case)
    const check = await pool.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'sessions' 
      AND LOWER(column_name) = 'csrftokenversion'
    `);
    
    if (check.rows.length > 0) {
      console.log("⚠️  Column already exists (may be different case)");
      console.log(`   Found: ${check.rows[0].column_name}`);
      
      // Try to alter to add the column with proper case
      try {
        // Drop the old column if it exists
        await pool.query('ALTER TABLE sessions DROP COLUMN IF EXISTS "csrfTokenVersion"');
        console.log("✅ Dropped existing lowercase column");
      } catch (e) {
        // Column may not exist with proper case
      }
    }
    
    // Read and execute the migration
    const sql = await readFile(join(process.cwd(), "migrations", "018-add-csrf-token-version.sql"), "utf8");
    
    await pool.query("BEGIN");
    await pool.query(sql);
    await pool.query("COMMIT");
    
    console.log("✅ Migration executed successfully!\n");
    
    // Verify
    const verify = await pool.query(`
      SELECT column_name, data_type, column_default
      FROM information_schema.columns
      WHERE table_name = 'sessions' AND column_name = 'csrfTokenVersion'
    `);
    
    if (verify.rows.length > 0) {
      console.log("✅ Column verification successful:");
      console.log(`   Name: ${verify.rows[0].column_name}`);
      console.log(`   Type: ${verify.rows[0].data_type}`);
      console.log(`   Default: ${verify.rows[0].column_default}\n`);
      console.log("✨ Migration completed successfully!");
    } else {
      console.log("❌ Column not found after migration");
      process.exit(1);
    }
  } catch (error) {
    console.error("\n❌ Migration failed:", error.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

run();
