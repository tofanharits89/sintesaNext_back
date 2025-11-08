/**
 * Script to update existing sessions to populate expires_at field
 * Run with: node -r dotenv/config scripts/update-existing-sessions.js
 */
import pg from 'pg';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env.local first, then .env as fallback
dotenv.config({ path: path.resolve(__dirname, '../.env.local') });
dotenv.config();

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
    console.log('🚀 Starting: Update existing sessions expires_at field');
    console.log('🔄 Connecting to PostgreSQL database...');
    pool = new pg.Pool(dbConfig);
    const client = await pool.connect();

    try {
      // Check if there are sessions with NULL expires_at
      const nullCheck = await client.query(
        'SELECT COUNT(*) FROM sessions WHERE expires_at IS NULL'
      );
      const nullCount = parseInt(nullCheck.rows[0].count);

      if (nullCount > 0) {
        console.log(`⚠️  Found ${nullCount} sessions with NULL expires_at`);

        // Update expires_at from absolute_expires_at
        const result = await client.query(`
          UPDATE sessions
          SET expires_at = TO_TIMESTAMP(absolute_expires_at / 1000)
          WHERE expires_at IS NULL
        `);

        console.log(`✅ Updated ${result.rowCount} sessions`);
      } else {
        console.log('✅ All sessions already have expires_at populated');
      }
    } finally {
      client.release();
    }
  } catch (e) {
    console.error('❌ Script failed:', e?.message || e);
    process.exit(1);
  } finally {
    if (pool) {
      await pool.end();
      console.log('🔌 PostgreSQL connection pool closed');
    }
  }
}

// Invoke
await run();
console.log('✨ Script completed successfully');
