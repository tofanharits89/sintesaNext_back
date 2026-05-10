import { join, dirname } from "path";
import { fileURLToPath } from "url";
import pg from "pg";
import dotenv from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load .env.local first, then fallback to .env
dotenv.config({ path: join(__dirname, "..", ".env.local") });
dotenv.config({ path: join(__dirname, "..", ".env") });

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
    console.log("🚀 Starting Daily Aggregate Realisasi Update...");
    console.time("⏱️ Update Duration");

    pool = new Pool(dbConfig);
    const client = await pool.connect();
    
    try {
      await client.query("BEGIN");

      // 1. Update 2026 Aggregate
      console.log("🔄 Rebuilding 2026 aggregate table...");
      await client.query(`TRUNCATE TABLE monev2026.agregat_realisasi_harian_2026;`);
      
      const res2026 = await client.query(`
        INSERT INTO monev2026.agregat_realisasi_harian_2026 (tgsp2d, kddept, jenbel, total_rupiah)
        SELECT 
            "TGSP2D" AS tgsp2d,
            "KDDEPT" AS kddept,
            LEFT("KDAKUN", 2) AS jenbel,
            SUM("RUPIAH") AS total_rupiah
        FROM monev2026.pa_realisasi_2026
        WHERE "TGSP2D" IS NOT NULL
        GROUP BY "TGSP2D", "KDDEPT", LEFT("KDAKUN", 2);
      `);
      console.log(`✅ 2026 aggregate updated. Inserted ${res2026.rowCount} rows.`);

      await client.query("COMMIT");
      console.log("\n✨ Daily aggregate update completed successfully!");
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("\n❌ Transaction failed:", error.message);
      process.exit(1);
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("\n❌ Database connection failed:", error.message);
    process.exit(1);
  } finally {
    if (pool) await pool.end();
    console.timeEnd("⏱️ Update Duration");
  }
}

await run();
