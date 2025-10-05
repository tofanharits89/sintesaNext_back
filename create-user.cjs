const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

async function createTestUser() {
  const connection = await mysql.createConnection({
    host: 'host.docker.internal',
    port: 3399,
    user: 'root',
    password: 'pdpsipa2025',
    database: 'v3_next'
  });

  try {
    const [rows] = await connection.execute(
      'SELECT * FROM users WHERE username = ?', 
      ['user']
    );
    
    if (rows.length === 0) {
      console.log('Creating test user...');
      const hashedPassword = await bcrypt.hash('Aa!234567890', 10);
      
      await connection.execute(
        `INSERT INTO users (
          id, username, name, email, password, role, status, 
          login_attempts, locked_until, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
        [
          '39469013-df11-4d72-9f9c-6caa89fb70e5',
          'user',
          'Test User',
          'user@example.com',
          hashedPassword,
          'lainnya',
          'active',
          0,
          null
        ]
      );
      
      console.log('Test user created successfully');
    } else {
      console.log('Test user already exists:', rows[0].username, rows[0].status);
    }
  } catch (error) {
    console.error('Error:', error.message);
  } finally {
    await connection.end();
  }
}

createTestUser();