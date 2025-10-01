import mysql from 'mysql2/promise';

(async () => {
  const connection = await mysql.createConnection({
    host: 'localhost',
    port: 3399,
    user: 'root',
    password: 'pdpsipa2025',
    database: 'v3_next'
  });

  console.log('Testing JSON_EXTRACT syntax...');
  
  const userId = '1';
  
  // Test the correct syntax
  const query = `
    SELECT COUNT(*) as count FROM messages 
    WHERE conversation_id = '1' 
      AND recipient_id = '${userId}' 
      AND is_deleted = 0
      AND (
        opened_status IS NULL
        OR opened_status = ''
        OR JSON_EXTRACT(CAST(opened_status AS JSON), '$."${userId}"') IS NULL
      )
  `;
  
  console.log('Query:', query);
  
  try {
    const [result] = await connection.execute(query);
    console.log('Result:', result);
  } catch (error) {
    console.error('Error:', error.message);
  }
  
  await connection.end();
})().catch(console.error);