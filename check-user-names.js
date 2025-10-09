const mysql = require('mysql2/promise');

async function checkUserNames() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 3399,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || 'pdpsipa2025',
    database: process.env.DB_NAME || 'v3_next'
  });

  try {
    console.log('Checking user names in database...\n');
    
    const [rows] = await connection.execute(
      'SELECT id, username, name, email, role FROM users ORDER BY username'
    );
    
    console.log('Current users in database:');
    console.log('='.repeat(80));
    rows.forEach((user, index) => {
      console.log(`${index + 1}. Username: ${user.username}`);
      console.log(`   Name: "${user.name}"`);
      console.log(`   Email: ${user.email}`);
      console.log(`   Role: ${user.role}`);
      console.log('-'.repeat(80));
    });
    
    console.log(`\nTotal users: ${rows.length}`);
    
    // Check if any user has "user" or "User" as their name
    const problematicUsers = rows.filter(u => 
      u.name === 'user' || u.name === 'User' || !u.name
    );
    
    if (problematicUsers.length > 0) {
      console.log('\n⚠️  Found users with problematic names:');
      problematicUsers.forEach(u => {
        console.log(`   - ${u.username}: name = "${u.name}"`);
      });
    } else {
      console.log('\n✅ All users have proper names set');
    }
    
  } catch (error) {
    console.error('Error:', error.message);
  } finally {
    await connection.end();
  }
}

checkUserNames();
