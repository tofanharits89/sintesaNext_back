import sequelize from './dist/config/sequelize.js';
import { Message, Conversation } from './dist/models/index.js';
import logger from './dist/config/logger.js';

async function debugMessages() {
  try {
    // Test connection
    await sequelize.authenticate();
    console.log('✅ Database connected successfully');
    
    // Check total messages count
    const messageCount = await Message.count();
    console.log(`📊 Total messages in database: ${messageCount}`);
    
    // Check total conversations count
    const conversationCount = await Conversation.count();
    console.log(`💬 Total conversations in database: ${conversationCount}`);
    
    // Get sample messages
    const messages = await Message.findAll({
      limit: 5,
      order: [['created_at', 'DESC']],
      raw: true
    });
    console.log('📝 Sample messages:', JSON.stringify(messages, null, 2));
    
    // Check conversations with their last_message_id
    const conversations = await Conversation.findAll({
      attributes: ['id', 'last_message_id', 'last_message_at', 'updated_at'],
      limit: 5,
      raw: true
    });
    console.log('💬 Sample conversations:', JSON.stringify(conversations, null, 2));
    
    // Check conversations with last_message_id set
    const conversationsWithLastMessage = await Conversation.findAll({
      where: {
        last_message_id: { [sequelize.Op.ne]: null }
      },
      limit: 5
    });
    console.log(`🔗 Conversations with last_message_id set: ${convsWithMessages}`);
    
  } catch (error) {
    console.error('❌ Error:', error);
  } finally {
    await sequelize.close();
  }
}

debugMessages();