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
    pool = new Pool(dbConfig);
    const client = await pool.connect();
    
    try {
      const res = await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'monev2024' AND table_name = 'pa_realisasi_2024';");
      console.log("Columns:", res.rows.map(r => r.column_name));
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
