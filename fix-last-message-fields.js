import sequelize from './dist/config/sequelize.js';
import logger from './dist/config/logger.js';

async function fixLastMessageFields() {
  try {
    console.log('🔧 Starting last_message_id and last_message_at fix...');
    
    // Test database connection
    await sequelize.authenticate();
    console.log('✅ Database connected successfully');
    
    // Update conversations with their latest message info
    console.log('📝 Updating conversations with last message data...');
    
    const [updateResult] = await sequelize.query(`
      UPDATE conversations c
      JOIN (
        SELECT 
          m1.conversation_id,
          m1.id as last_message_id,
          m1.created_at as last_message_at
        FROM messages m1
        JOIN (
          SELECT 
            conversation_id, 
            MAX(created_at) as max_created_at
          FROM messages 
          GROUP BY conversation_id
        ) m2 ON m1.conversation_id = m2.conversation_id 
               AND m1.created_at = m2.max_created_at
      ) latest ON c.id = latest.conversation_id
      SET 
        c.last_message_id = latest.last_message_id,
        c.last_message_at = latest.last_message_at
    `);
    
    console.log('✅ Update completed. Affected rows:', updateResult.affectedRows);
    
    // Verify the fix
    const [verifyResult] = await sequelize.query(`
      SELECT 
        c.id,
        c.last_message_id,
        c.last_message_at,
        m.content as last_message_content
      FROM conversations c
      LEFT JOIN messages m ON m.id = c.last_message_id
      WHERE c.last_message_id IS NOT NULL
      ORDER BY c.last_message_at DESC
      LIMIT 5
    `);
    
    console.log('🔍 Verification - Updated conversations:');
    console.log(JSON.stringify(verifyResult, null, 2));
    
    // Check if any conversations still have null last_message_id
    const [nullCheck] = await sequelize.query(`
      SELECT COUNT(*) as null_count
      FROM conversations c
      WHERE EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id)
        AND c.last_message_id IS NULL
    `);
    
    console.log(`📊 Conversations with messages but null last_message_id: ${nullCheck[0].null_count}`);
    
    if (nullCheck[0].null_count === 0) {
      console.log('🎉 All conversations with messages now have proper last_message_id!');
    } else {
      console.log('⚠️  Some conversations still need fixing');
    }
    
  } catch (error) {
    console.error('❌ Error fixing last message fields:', error);
  } finally {
    process.exit(0);
  }
}

fixLastMessageFields();