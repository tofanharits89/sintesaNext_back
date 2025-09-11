import sequelize from './dist/config/sequelize.js';

async function checkMessages() {
  try {
    await sequelize.authenticate();
    console.log('✅ Database connected');
    
    // Check messages for the conversations
    const [results] = await sequelize.query(`
      SELECT 
        conversation_id, 
        COUNT(*) as message_count, 
        MAX(created_at) as latest_message,
        MAX(id) as latest_message_id
      FROM messages 
      WHERE conversation_id IN ('20d0e7f9-c46a-49ac-9690-798e62e82029', 'c4dacb6a-6bad-4237-838d-278ca2226466') 
      GROUP BY conversation_id
    `);
    
    console.log('Messages for conversations:', JSON.stringify(results, null, 2));
    
    // Also check a sample of actual messages
    const [sampleMessages] = await sequelize.query(`
      SELECT id, conversation_id, content, created_at, sender_id
      FROM messages 
      WHERE conversation_id IN ('20d0e7f9-c46a-49ac-9690-798e62e82029', 'c4dacb6a-6bad-4237-838d-278ca2226466')
      ORDER BY created_at DESC
      LIMIT 5
    `);
    
    console.log('Sample messages:', JSON.stringify(sampleMessages, null, 2));
    
  } catch (error) {
    console.error('Error:', error);
  } finally {
    process.exit(0);
  }
}

checkMessages();