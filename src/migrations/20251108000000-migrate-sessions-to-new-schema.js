/**
 * Migration: Migrate sessions table to new schema
 * Adds missing columns for the new session management system
 * - sid VARCHAR(64) - Session identifier
 * - role VARCHAR(20) - User role
 * - remember_me BOOLEAN - Remember me flag
 * - absolute_expires_at BIGINT - Epoch milliseconds when session expires
 */
import pg from 'pg';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env.local first, then .env as fallback
dotenv.config({ path: path.resolve(__dirname, '../../.env.local') });
dotenv.config(); // Load .env as fallback

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'your_database',
  port: Number(process.env.DB_PORT || 5432),
};

async function run() {
  let pool;
  try {
    console.log('🚀 Starting migration: migrate sessions to new schema');
    console.log('🔄 Connecting to PostgreSQL database...');
    pool = new pg.Pool(dbConfig);
    const client = await pool.connect();

    try {
      // Helper function to check if column exists in PostgreSQL
      const columnExists = async (tableName, columnName) => {
        const result = await client.query(
          `SELECT 1 FROM information_schema.columns
           WHERE table_name = $1 AND column_name = $2`,
          [tableName, columnName]
        );
        return result.rows.length > 0;
      };

      // Add sid column if not exists
      if (!(await columnExists('sessions', 'sid'))) {
        await client.query(
          `ALTER TABLE sessions ADD COLUMN sid VARCHAR(64) NOT NULL DEFAULT ''`
        );
        console.log('✅ Added sid column');
      } else {
        console.log('⚠️  Column sid already exists, skipping');
      }

      // Populate sid column for existing records if empty
      console.log('🔄 Populating sid column for existing records...');
      await client.query(
        `UPDATE sessions SET sid = id WHERE sid = '' OR sid IS NULL`
      );
      console.log('✅ Populated sid column');

      // Check for duplicate sid values
      const duplicateCheck = await client.query(
        `SELECT sid, COUNT(*) as count FROM sessions WHERE sid != '' GROUP BY sid HAVING COUNT(*) > 1`
      );
      if (duplicateCheck.rows.length > 0) {
        console.log('⚠️  Found duplicate sid values, generating unique values...');
        // Generate unique sids for duplicates
        await client.query(`
          WITH numbered AS (
            SELECT id, sid, ROW_NUMBER() OVER (PARTITION BY sid ORDER BY created_at) as rn
            FROM sessions WHERE sid != ''
          )
          UPDATE sessions
          SET sid = sid || '-' || rn::text
          FROM numbered
          WHERE sessions.id = numbered.id AND numbered.rn > 1
        `);
        console.log('✅ Fixed duplicate sid values');
      }

      // Add role column if not exists
      if (!(await columnExists('sessions', 'role'))) {
        await client.query(
          `ALTER TABLE sessions ADD COLUMN role VARCHAR(20) NOT NULL DEFAULT 'user'`
        );
        console.log('✅ Added role column');
      } else {
        console.log('⚠️  Column role already exists, skipping');
      }

      // Set default role for existing records
      await client.query(
        `UPDATE sessions SET role = 'kppn' WHERE role IS NULL OR role = ''`
      );
      console.log('✅ Set default role for existing records');

      // Add remember_me column if not exists
      if (!(await columnExists('sessions', 'remember_me'))) {
        await client.query(
          `ALTER TABLE sessions ADD COLUMN remember_me BOOLEAN NOT NULL DEFAULT false`
        );
        console.log('✅ Added remember_me column');
      } else {
        console.log('⚠️  Column remember_me already exists, skipping');
      }

      // Set default remember_me for existing records
      await client.query(
        `UPDATE sessions SET remember_me = false WHERE remember_me IS NULL`
      );
      console.log('✅ Set default remember_me for existing records');

      // Add absolute_expires_at column if not exists
      if (!(await columnExists('sessions', 'absolute_expires_at'))) {
        await client.query(
          `ALTER TABLE sessions ADD COLUMN absolute_expires_at BIGINT NOT NULL DEFAULT 0`
        );
        console.log('✅ Added absolute_expires_at column');
      } else {
        console.log('⚠️  Column absolute_expires_at already exists, skipping');
      }

      // Set absolute_expires_at for existing records (default to 8 hours from now)
      await client.query(
        `UPDATE sessions SET absolute_expires_at = EXTRACT(EPOCH FROM NOW()) * 1000 + (8 * 60 * 60 * 1000) WHERE absolute_expires_at = 0 OR absolute_expires_at IS NULL`
      );
      console.log('✅ Set default absolute_expires_at for existing records');

      // Create unique index on sid if not exists
      const sidIndexExists = await client.query(
        `SELECT 1 FROM pg_indexes WHERE indexname = 'idx_sessions_sid_unique'`
      );
      if (sidIndexExists.rows.length === 0) {
        await client.query(
          `CREATE UNIQUE INDEX idx_sessions_sid_unique ON sessions(sid)`
        );
        console.log('✅ Created unique index on sid');
      } else {
        console.log('⚠️  Index idx_sessions_sid_unique already exists, skipping');
      }

      // Create index on user_id if not exists
      const userIndexExists = await client.query(
        `SELECT 1 FROM pg_indexes WHERE indexname = 'idx_sessions_user_id'`
      );
      if (userIndexExists.rows.length === 0) {
        await client.query(
          `CREATE INDEX idx_sessions_user_id ON sessions(user_id)`
        );
        console.log('✅ Created index on user_id');
      } else {
        console.log('⚠️  Index idx_sessions_user_id already exists, skipping');
      }

      // Create index on absolute_expires_at if not exists
      const absExpIndexExists = await client.query(
        `SELECT 1 FROM pg_indexes WHERE indexname = 'idx_sessions_absolute_expires_at'`
      );
      if (absExpIndexExists.rows.length === 0) {
        await client.query(
          `CREATE INDEX idx_sessions_absolute_expires_at ON sessions(absolute_expires_at)`
        );
        console.log('✅ Created index on absolute_expires_at');
      } else {
        console.log('⚠️  Index idx_sessions_absolute_expires_at already exists, skipping');
      }

      console.log('✅ Migration completed: sessions table migrated to new schema');
    } finally {
      client.release();
    }
  } catch (e) {
    console.error('❌ Migration failed:', e?.message || e);
    process.exit(1);
  } finally {
    if (pool) {
      await pool.end();
      console.log('🔌 PostgreSQL connection pool closed');
    }
  }
}

// Invoke when executed via node; safe to call directly in this script context
await run();

export default run;
