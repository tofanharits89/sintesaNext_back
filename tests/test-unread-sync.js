import mysql from 'mysql2/promise';

(async () => {
  const connection = await mysql.createConnection({
    host: 'localhost',
    port: 3399,
    user: 'root',
    password: 'pdpsipa2025',
    database: 'v3_next'
  });

  console.log('=== Testing unread count sync ===');
  
  const userId = '1';
  const conversationId = '1';
  const jsonPath = `$."${userId}"`;
  
  console.log('JSON Path:', jsonPath);
  
  // Count actual unread messages using the new logic
  const query = `
    SELECT COUNT(*) as count FROM messages 
    WHERE conversation_id = ? 
      AND recipient_id = ? 
      AND is_deleted = 0
      AND (
        opened_status IS NULL
        OR opened_status = ''
        OR JSON_EXTRACT(CAST(opened_status AS JSON), ?) IS NULL
      )
  `;
  
  console.log('Query:', query);
  
  const [rows] = await connection.execute(query, [conversationId, userId, jsonPath]);
  console.log('Actual unread messages for user', userId, ':', rows[0].count);
  
  // Get stored unread count
  const [counters] = await connection.execute(
    'SELECT unread_count FROM unread_counters WHERE conversation_id = ? AND user_id = ?', 
    [conversationId, userId]
  );
  
  const storedCount = counters.length > 0 ? counters[0].unread_count : 0;
  console.log('Stored unread count:', storedCount);
  
  // Check if sync is needed
  const actualCount = rows[0].count;
  if (actualCount !== storedCount) {
    console.log(`❌ INCONSISTENCY DETECTED: Actual=${actualCount}, Stored=${storedCount}`);
    console.log('Syncing unread count...');
    
    // Update the stored count
    await connection.execute(
      `INSERT INTO unread_counters (id, conversation_id, user_id, unread_count, created_at, updated_at)
       VALUES (UUID(), ?, ?, ?, NOW(), NOW())
       ON DUPLICATE KEY UPDATE 
       unread_count = VALUES(unread_count),
       updated_at = VALUES(updated_at)`,
      [conversationId, userId, actualCount]
    );
    
    console.log('✅ Unread count synced successfully');
  } else {
    console.log('✅ Unread counts are consistent');
  }
  
  await connection.end();
})().catch(console.error);