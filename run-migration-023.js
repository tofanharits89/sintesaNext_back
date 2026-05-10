import { readFile } from "fs/promises";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import pg from "pg";
import dotenv from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

dotenv.config({ path: join(__dirname, ".env.local") });

const { Pool } = pg;

const dbConfig = {
  host: process.env.MONEV_DB_HOST || process.env.DB_HOST,
  user: process.env.MONEV_DB_USER || process.env.DB_USER,
  password: process.env.MONEV_DB_PASSWORD || process.env.DB_PASSWORD,
  database: process.env.MONEV_DB_NAME || process.env.DB_NAME,
  port: Number(process.env.MONEV_DB_PORT || process.env.DB_PORT || 5432),
};

async function run() {
  let pool;
  try {
    console.log("🚀 Running migration 023...");
    pool = new Pool(dbConfig);
    const client = await pool.connect();
    
    try {
      const sql = await readFile(join(__dirname, "migrations", "023-create-agregat-realisasi-2024.sql"), "utf8");
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("COMMIT");
      console.log("✅ Migration 023 executed successfully");
      
      // Update migrations table to prevent future runs from failing here
      // We use a try-catch for the migrations table insert just in case it doesn't exist
      try {
        await client.query(
          "INSERT INTO migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING",
          ["023-create-agregat-realisasi-2024.sql"]
        );
      } catch(e) {
        console.log("⚠️ Could not update migrations table (might not exist):", e.message);
      }
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("❌ Migration failed:", error.message);
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("❌ Connection failed:", error.message);
  } finally {
    if (pool) await pool.end();
  }
}

await run();
