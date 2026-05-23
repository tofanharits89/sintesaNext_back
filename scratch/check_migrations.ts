import pg from "pg";
import dotenv from "dotenv";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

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

async function check() {
  const pool = new Pool(dbConfig);
  try {
    const client = await pool.connect();
    console.log("Connected to DB:", dbConfig.database, "on", dbConfig.host);

    // Check if tables exist
    const tablesRes = await client.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'"
    );
    console.log("Existing tables in public schema:");
    console.log(tablesRes.rows.map(r => r.table_name));

    // Check migrations table if exists
    const hasMigrationsTable = tablesRes.rows.some(r => r.table_name === "migrations");
    if (hasMigrationsTable) {
      const migsRes = await client.query("SELECT * FROM migrations ORDER BY filename");
      console.log("Recorded migrations in migrations table:");
      console.log(migsRes.rows);
    } else {
      console.log("No migrations table exists!");
    }

    client.release();
  } catch (err: any) {
    console.error("Error:", err.message);
  } finally {
    await pool.end();
  }
}

check();
