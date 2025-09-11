import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

const dbConfig = {
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME
};

console.log('Attempting to connect to database...');
console.log('Host:', dbConfig.host);
console.log('Port:', dbConfig.port);
console.log('Database:', dbConfig.database);
console.log('User:', dbConfig.user);

async function checkSessionsSchema() {
  let connection;
  
  try {
    connection = await mysql.createConnection(dbConfig);
    console.log('✅ Database connection successful!');
    
    // Check table structure
    console.log('\n📋 Sessions table structure:');
    const [columns] = await connection.execute('DESCRIBE sessions');
    console.table(columns);
    
    // Check existing indexes
    console.log('\n🔍 Existing indexes on sessions table:');
    const [indexes] = await connection.execute(`
      SHOW INDEX FROM sessions
    `);
    console.table(indexes.map(idx => ({
      Key_name: idx.Key_name,
      Column_name: idx.Column_name,
      Non_unique: idx.Non_unique,
      Seq_in_index: idx.Seq_in_index
    })));
    
    // Check if token_hash columns exist
    const tokenHashExists = columns.some(col => col.Field === 'token_hash');
    const refreshTokenHashExists = columns.some(col => col.Field === 'refresh_token_hash');
    
    console.log('\n🔎 Token hash columns status:');
    console.log('token_hash exists:', tokenHashExists);
    console.log('refresh_token_hash exists:', refreshTokenHashExists);
    
    // Check if our target indexes exist
    const targetIndexes = [
      'idx_sessions_token_hash',
      'idx_sessions_refresh_token_hash', 
      'idx_sessions_active_hash',
      'idx_sessions_refresh_active_hash',
      'idx_sessions_expires_at'
    ];
    
    console.log('\n📊 Target indexes status:');
    targetIndexes.forEach(indexName => {
      const exists = indexes.some(idx => idx.Key_name === indexName);
      console.log(`${indexName}: ${exists ? '✅ EXISTS' : '❌ MISSING'}`);
    });
    
  } catch (error) {
    console.error('❌ Database error:', error.message);
  } finally {
    if (connection) {
      await connection.end();
      console.log('\n🔌 Database connection closed.');
    }
  }
}

checkSessionsSchema();