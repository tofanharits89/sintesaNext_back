/**
 * Migration: Augment sessions table with device/socket fields (idempotent)
 * - device_fingerprint VARCHAR(32)
 * - socket_connected BOOLEAN
 * - socket_id VARCHAR(128)
 * - indexes: idx_sessions_device_fingerprint, idx_sessions_user_device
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
    console.log('🚀 Starting migration: augment sessions (device/socket fields)');
    console.log('🔄 Connecting to database...');
    conn = await mysql.createConnection(dbConfig);

    const statements = [
      // Add columns if not exist
      `ALTER TABLE sessions ADD COLUMN IF NOT EXISTS device_fingerprint VARCHAR(32) NULL COMMENT 'SHA256-based device fingerprint (first 32 chars)'`,
      `ALTER TABLE sessions ADD COLUMN IF NOT EXISTS socket_connected TINYINT(1) NULL`,
      `ALTER TABLE sessions ADD COLUMN IF NOT EXISTS socket_id VARCHAR(128) NULL`,
      // Add indexes if not exist
      `CREATE INDEX IF NOT EXISTS idx_sessions_device_fingerprint ON sessions(device_fingerprint)`,
      `CREATE INDEX IF NOT EXISTS idx_sessions_user_device ON sessions(user_id, device_fingerprint)`
    ];

    for (let i = 0; i < statements.length; i++) {
      const sql = statements[i];
      try {
        await conn.execute(sql);
        console.log(`✅ Executed ${i + 1}/${statements.length}: ${sql.slice(0, 80)}...`);
      } catch (err) {
        // Fallback for MySQL versions without IF NOT EXISTS on ALTER/INDEX
        const msg = String(err && err.message || err);
        if (/Duplicate column|ER_DUP_FIELDNAME|already exists/i.test(msg) || /Duplicate key|ER_DUP_KEYNAME/i.test(msg)) {
          console.log(`⚠️  Skipped (exists): ${sql.slice(0, 80)}...`);
        } else if (/Check that column exists|syntax|ER_PARSE_ERROR/i.test(msg)) {
          // Attempt manual existence check then conditional execution
          if (sql.includes('ADD COLUMN') && sql.includes('device_fingerprint')) {
            const [rows] = await conn.execute(`SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME='sessions' AND COLUMN_NAME='device_fingerprint'`);
            if (!Array.isArray(rows) || rows.length === 0) {
              await conn.execute(`ALTER TABLE sessions ADD COLUMN device_fingerprint VARCHAR(32) NULL COMMENT 'SHA256-based device fingerprint (first 32 chars)'`);
              console.log('✅ Added device_fingerprint');
            }
          } else if (sql.includes('ADD COLUMN') && sql.includes('socket_connected')) {
            const [rows] = await conn.execute(`SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME='sessions' AND COLUMN_NAME='socket_connected'`);
            if (!Array.isArray(rows) || rows.length === 0) {
              await conn.execute(`ALTER TABLE sessions ADD COLUMN socket_connected TINYINT(1) NULL`);
              console.log('✅ Added socket_connected');
            }
          } else if (sql.includes('ADD COLUMN') && sql.includes('socket_id')) {
            const [rows] = await conn.execute(`SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME='sessions' AND COLUMN_NAME='socket_id'`);
            if (!Array.isArray(rows) || rows.length === 0) {
              await conn.execute(`ALTER TABLE sessions ADD COLUMN socket_id VARCHAR(128) NULL`);
              console.log('✅ Added socket_id');
            }
          } else if (sql.includes('CREATE INDEX') && sql.includes('idx_sessions_device_fingerprint')) {
            const [rows] = await conn.execute(`SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME='sessions' AND INDEX_NAME='idx_sessions_device_fingerprint'`);
            if (!Array.isArray(rows) || rows.length === 0) {
              await conn.execute(`CREATE INDEX idx_sessions_device_fingerprint ON sessions(device_fingerprint)`);
              console.log('✅ Created idx_sessions_device_fingerprint');
            }
          } else if (sql.includes('CREATE INDEX') && sql.includes('idx_sessions_user_device')) {
            const [rows] = await conn.execute(`SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME='sessions' AND INDEX_NAME='idx_sessions_user_device'`);
            if (!Array.isArray(rows) || rows.length === 0) {
              await conn.execute(`CREATE INDEX idx_sessions_user_device ON sessions(user_id, device_fingerprint)`);
              console.log('✅ Created idx_sessions_user_device');
            }
          } else {
            throw err;
          }
        } else {
          throw err;
        }
      }
    }

    console.log('🎉 Migration completed: sessions table ensured for device/socket fields');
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

// Invoke when executed via node; safe to call directly in this script context
await run();

export default run;
