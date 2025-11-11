/**
 * Migration: Create password_history table (idempotent)
 * Purpose: Track password history to prevent password reuse
 * Security Issue #7: Weak Password Requirements
 *
 * Features:
 * - Stores last 5 password hashes per user
 * - Automatic cleanup via application logic
 * - Cascade delete when user is deleted
 * - Indexed for efficient queries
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
    console.log('🚀 Starting migration: create password_history table');
    console.log('🔄 Connecting to PostgreSQL database...');
    pool = new pg.Pool(dbConfig);
    const client = await pool.connect();

    try {
      // Check if table already exists in PostgreSQL
      const tableExists = await client.query(
        `SELECT 1 FROM information_schema.tables
         WHERE table_name = 'password_history'`
      );

      if (tableExists.rows.length > 0) {
        console.log('⚠️  Table password_history already exists');
        console.log('🗑️  Dropping existing table to recreate with correct schema...');
        await client.query('DROP TABLE password_history');
        console.log('✅ Dropped existing table');
      }

      // Check the actual data type of users.id column
      console.log('🔍 Checking users.id column type...');
      const userIdInfo = await client.query(
        `SELECT data_type, character_maximum_length, udt_name
         FROM information_schema.columns
         WHERE table_name = 'users'
         AND column_name = 'id'`
      );

      if (userIdInfo.rows.length === 0) {
        throw new Error('Could not find users.id column. Make sure users table exists.');
      }

      const userIdType = userIdInfo.rows[0];
      console.log('📋 users.id column details:', JSON.stringify(userIdType, null, 2));

      // Build column definition for PostgreSQL
      let userIdColumnDef;
      if (userIdType.udt_name === 'uuid') {
        userIdColumnDef = 'UUID';
      } else if (userIdType.data_type === 'character varying') {
        userIdColumnDef = `VARCHAR(${userIdType.character_maximum_length || 255})`;
      } else {
        // Default to UUID for new implementations
        userIdColumnDef = 'UUID';
      }
      console.log(`✅ Using column definition: ${userIdColumnDef}`);

      // Create password_history table with PostgreSQL syntax
      console.log('📝 Creating password_history table...');
      await client.query(`
        CREATE TABLE password_history (
          id SERIAL PRIMARY KEY,
          user_id ${userIdColumnDef} NOT NULL,
          password_hash VARCHAR(255) NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);

      console.log('✅ Created password_history table');

      // Create index for efficient queries
      await client.query(`
        CREATE INDEX idx_password_history_user_created
        ON password_history (user_id, created_at)
      `);
      console.log('✅ Created index idx_password_history_user_created');

      // Add foreign key constraint
      try {
        await client.query(`
          ALTER TABLE password_history
          ADD CONSTRAINT fk_password_history_user
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        `);
        console.log('✅ Added foreign key constraint to users table');
      } catch (fkError) {
        console.warn('⚠️  Could not add foreign key constraint:', fkError.message);
        console.warn('⚠️  Table created without foreign key. Data integrity must be maintained by application.');
      }

      console.log('🎉 Migration completed successfully');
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

// Invoke when executed via node
await run();

export default run;
