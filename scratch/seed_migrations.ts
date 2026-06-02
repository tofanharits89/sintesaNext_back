import pg from "pg";
import dotenv from "dotenv";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { readdir } from "fs/promises";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

dotenv.config({ path: join(__dirname, "..", ".env.local") });
dotenv.config({ path: join(__dirname, "..", ".env") });

const { Pool } = pg;

const dbConfig = {
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: Number(process.env.DB_PORT || 5432),
};

async function seed() {
  const pool = new Pool(dbConfig);
  try {
    const client = await pool.connect();
    console.log("Connected to DB:", dbConfig.database, "on", dbConfig.host);

    // Get all migration files
    const files = await readdir(join(__dirname, "..", "migrations"));
    const migrationFiles = files
      .filter(f => f.match(/^\d+.*\.sql$/))
      .sort();

    // Filter out our new migration 024 so it actually runs
    const existingMigrations = migrationFiles.filter(f => !f.startsWith("024"));

    console.log(`Seeding ${existingMigrations.length} existing migrations...`);

    for (const filename of existingMigrations) {
      await client.query(
        "INSERT INTO migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING",
        [filename]
      );
      console.log(`✅ Marked ${filename} as executed`);
    }

    console.log("🎉 Seeding completed!");

    client.release();
  } catch (err: any) {
    console.error("Error:", err.message);
  } finally {
    await pool.end();
  }
}

seed();
