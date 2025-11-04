/**
 * Migration: Augment sessions table with device/socket fields (idempotent)
 * - device_fingerprint VARCHAR(32)
 * - socket_connected BOOLEAN
 * - socket_id VARCHAR(128)
 * - indexes: idx_sessions_device_fingerprint, idx_sessions_user_device
 */
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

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
    console.log('🚀 Starting migration: augment sessions (device/socket fields)');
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

      // Helper function to check if index exists in PostgreSQL
      const indexExists = async (indexName) => {
        const result = await client.query(
          `SELECT 1 FROM pg_indexes WHERE indexname = $1`,
          [indexName]
        );
        return result.rows.length > 0;
      };

      // Add device_fingerprint column if not exists
      if (!(await columnExists('sessions', 'device_fingerprint'))) {
        await client.query(
          `ALTER TABLE sessions ADD COLUMN device_fingerprint VARCHAR(32) NULL`
        );
        console.log('✅ Added device_fingerprint column');
      } else {
        console.log('⚠️  Column device_fingerprint already exists, skipping');
      }

      // Add socket_connected column if not exists
      if (!(await columnExists('sessions', 'socket_connected'))) {
        await client.query(
          `ALTER TABLE sessions ADD COLUMN socket_connected BOOLEAN NULL`
        );
        console.log('✅ Added socket_connected column');
      } else {
        console.log('⚠️  Column socket_connected already exists, skipping');
      }

      // Add socket_id column if not exists
      if (!(await columnExists('sessions', 'socket_id'))) {
        await client.query(
          `ALTER TABLE sessions ADD COLUMN socket_id VARCHAR(128) NULL`
        );
        console.log('✅ Added socket_id column');
      } else {
        console.log('⚠️  Column socket_id already exists, skipping');
      }

      // Create idx_sessions_device_fingerprint index if not exists
      if (!(await indexExists('idx_sessions_device_fingerprint'))) {
        await client.query(
          `CREATE INDEX idx_sessions_device_fingerprint ON sessions(device_fingerprint)`
        );
        console.log('✅ Created idx_sessions_device_fingerprint index');
      } else {
        console.log('⚠️  Index idx_sessions_device_fingerprint already exists, skipping');
      }

      // Create idx_sessions_user_device index if not exists
      if (!(await indexExists('idx_sessions_user_device'))) {
        await client.query(
          `CREATE INDEX idx_sessions_user_device ON sessions(user_id, device_fingerprint)`
        );
        console.log('✅ Created idx_sessions_user_device index');
      } else {
        console.log('⚠️  Index idx_sessions_user_device already exists, skipping');
      }

      console.log('🎉 Migration completed: sessions table ensured for device/socket fields');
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
