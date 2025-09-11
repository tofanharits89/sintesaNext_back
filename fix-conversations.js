import { Conversation, Message } from './dist/models/index.js';
import sequelize from './dist/config/sequelize.js';
import logger from './dist/config/logger.js';

async function fixConversations() {
  try {
    console.log('🔧 Starting conversation fix...');
    
    // Test database connection
    await sequelize.authenticate();
    console.log('✅ Database connected successfully');
    
    // Find conversations that have messages but no last_message_id
    const conversationsToFix = await sequelize.query(`
      SELECT DISTINCT c.id as conversation_id, c.last_message_id, c.last_message_at
      FROM conversations c
      INNER JOIN messages m ON m.conversation_id = c.id
      WHERE c.last_message_id IS NULL
      ORDER BY c.id
    `, { type: sequelize.QueryTypes.SELECT });
    
    console.log(`📋 Found ${conversationsToFix.length} conversations to fix`);
    
    for (const conv of conversationsToFix) {
      console.log(`\n🔄 Fixing conversation ${conv.conversation_id}...`);
      
      // Get the latest message for this conversation
      const latestMessage = await Message.findOne({
        where: { conversation_id: conv.conversation_id },
        order: [['created_at', 'DESC']]
      });
      
      if (latestMessage) {
        // Update the conversation with the latest message info
        await Conversation.update({
          last_message_id: latestMessage.id,
          last_message_at: latestMessage.created_at,
          updated_at: new Date()
        }, {
          where: { id: conv.conversation_id }
        });
        
        console.log(`✅ Updated conversation ${conv.conversation_id} with message ${latestMessage.id}`);
      } else {
        console.log(`⚠️  No messages found for conversation ${conv.conversation_id}`);
      }
    }
    
    // Verify the fix
    const fixedCount = await sequelize.query(`
      SELECT COUNT(*) as count
      FROM conversations c
      INNER JOIN messages m ON m.conversation_id = c.id
      WHERE c.last_message_id IS NOT NULL
    `, { type: sequelize.QueryTypes.SELECT });
    
    console.log(`\n🎉 Fix complete! ${fixedCount[0].count} conversations now have last_message_id set`);
    
  } catch (error) {
    console.error('❌ Error fixing conversations:', error);
  } finally {
    await sequelize.close();
  }
}

fixConversations();