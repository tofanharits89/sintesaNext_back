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
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config();

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'your_database',
  port: Number(process.env.DB_PORT || 3306),
};

async function run() {
  let conn;
  try {
    console.log('🚀 Starting migration: create password_history table');
    console.log('🔄 Connecting to database...');
    conn = await mysql.createConnection(dbConfig);

    // Check if table already exists
    const [tables] = await conn.execute(
      `SELECT 1 FROM INFORMATION_SCHEMA.TABLES 
       WHERE TABLE_SCHEMA = DATABASE() 
       AND TABLE_NAME = 'password_history'`
    );

    if (Array.isArray(tables) && tables.length > 0) {
      console.log('⚠️  Table password_history already exists');
      console.log('🗑️  Dropping existing table to recreate with correct schema...');
      await conn.execute('DROP TABLE password_history');
      console.log('✅ Dropped existing table');
    }

    // Check the actual data type of users.id column including collation
    console.log('🔍 Checking users.id column type...');
    const [userIdInfo] = await conn.execute(
      `SELECT COLUMN_TYPE, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, 
              CHARACTER_SET_NAME, COLLATION_NAME
       FROM INFORMATION_SCHEMA.COLUMNS 
       WHERE TABLE_SCHEMA = DATABASE() 
       AND TABLE_NAME = 'users' 
       AND COLUMN_NAME = 'id'`
    );

    if (!Array.isArray(userIdInfo) || userIdInfo.length === 0) {
      throw new Error('Could not find users.id column. Make sure users table exists.');
    }

    const userIdType = userIdInfo[0];
    console.log('📋 users.id column details:', JSON.stringify(userIdType, null, 2));

    // Build column definition with exact type and collation
    let userIdColumnDef = userIdType.COLUMN_TYPE;
    if (userIdType.CHARACTER_SET_NAME && userIdType.COLLATION_NAME) {
      userIdColumnDef += ` CHARACTER SET ${userIdType.CHARACTER_SET_NAME} COLLATE ${userIdType.COLLATION_NAME}`;
    }
    console.log(`✅ Using exact column definition: ${userIdColumnDef}`);

    // Create password_history table with matching user_id type
    console.log('📝 Creating password_history table...');
    await conn.execute(`
      CREATE TABLE password_history (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id ${userIdColumnDef} NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_password_history_user_created (user_id, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      COMMENT='Stores password history to prevent password reuse'
    `);

    console.log('✅ Created password_history table');

    // Add foreign key constraint separately (more compatible)
    try {
      await conn.execute(`
        ALTER TABLE password_history 
        ADD CONSTRAINT fk_password_history_user 
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      `);
      console.log('✅ Added foreign key constraint to users table');
    } catch (fkError) {
      console.warn('⚠️  Could not add foreign key constraint:', fkError.message);
      console.warn('⚠️  Table created without foreign key. Data integrity must be maintained by application.');
    }

    console.log('✅ Created index idx_password_history_user_created');
    console.log('🎉 Migration completed successfully');

  } catch (e) {
    console.error('❌ Migration failed:', e?.message || e);
    process.exit(1);
  } finally {
    if (conn) {
      await conn.end();
      console.log('🔌 Database connection closed');
    }
  }
}

// Invoke when executed via node
await run();

export default run;
