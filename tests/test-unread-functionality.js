import sequelize from '../dist/config/sequelize.js';
import { v4 as uuidv4 } from 'uuid';

async function testUnreadCountFunctionality() {
  try {
    console.log('🧪 Testing Unread Count Functionality');
    console.log('=' .repeat(50));
    
    // Get test users and conversation
    const [users] = await sequelize.query('SELECT id, username FROM users LIMIT 3');
    const [conversations] = await sequelize.query('SELECT * FROM conversations LIMIT 1');
    
    if (users.length < 2 || conversations.length < 1) {
      console.log('❌ Not enough test data. Need at least 2 users and 1 conversation.');
      return;
    }
    
    const sender = users[0];
    const receiver = users[1];
    const conversation = conversations[0];
    
    console.log(`📝 Test Setup:`);
    console.log(`   Sender: ${sender.username} (${sender.id})`);
    console.log(`   Receiver: ${receiver.username} (${receiver.id})`);
    console.log(`   Conversation: ${conversation.id}`);
    console.log('');
    
    // Step 1: Check initial unread counts
    console.log('1️⃣ Checking initial unread counts...');
    const [initialUnreadCounters] = await sequelize.query(
      'SELECT * FROM unread_counters WHERE conversation_id = ?',
      { replacements: [conversation.id] }
    );
    console.log('   Initial unread_counters:', initialUnreadCounters);
    
    // Step 2: Insert a new message from sender
    console.log('\n2️⃣ Inserting new message...');
    const messageId = uuidv4();
    const messageContent = `Test message for unread count - ${new Date().toISOString()}`;
    
    // Determine recipient (the other participant in the conversation)
    const recipientId = conversation.participant1_id === sender.id ? 
      conversation.participant2_id : conversation.participant1_id;
    
    await sequelize.query(
      `INSERT INTO messages (id, conversation_id, sender_id, recipient_id, content, type, is_read, created_at, updated_at) 
       VALUES (?, ?, ?, ?, ?, 'text', 0, NOW(), NOW())`,
      { replacements: [messageId, conversation.id, sender.id, recipientId, messageContent] }
    );
    console.log(`   ✅ Message inserted: ${messageContent}`);
    
    // Step 3: Simulate unread count update (what should happen in real app)
    console.log('\n3️⃣ Updating unread count for receiver...');
    await sequelize.query(
      `INSERT INTO unread_counters (id, conversation_id, user_id, unread_count, created_at, updated_at)
       VALUES (?, ?, ?, 1, NOW(), NOW())
       ON DUPLICATE KEY UPDATE 
       unread_count = unread_count + 1, updated_at = NOW()`,
      { replacements: [uuidv4(), conversation.id, receiver.id] }
    );
    console.log('   ✅ Unread count updated');
    
    // Step 4: Check unread counts after message
    console.log('\n4️⃣ Checking unread counts after message...');
    const [afterMessageCounters] = await sequelize.query(
      'SELECT * FROM unread_counters WHERE conversation_id = ?',
      { replacements: [conversation.id] }
    );
    console.log('   Unread counters after message:', afterMessageCounters);
    
    // Step 5: Verify actual unread messages from messages table
    console.log('\n5️⃣ Verifying actual unread messages...');
    const [actualUnreadMessages] = await sequelize.query(
      `SELECT sender_id, COUNT(*) as unread_count 
       FROM messages 
       WHERE conversation_id = ? AND is_read = 0 
       GROUP BY sender_id`,
      { replacements: [conversation.id] }
    );
    console.log('   Actual unread messages by sender:', actualUnreadMessages);
    
    // Step 6: Simulate message being read (opened_status = 1)
    console.log('\n6️⃣ Simulating message being read...');
    await sequelize.query(
      'UPDATE messages SET is_read = 1, read_at = NOW() WHERE id = ?',
      { replacements: [messageId] }
    );
    console.log('   ✅ Message marked as read');
    
    // Step 7: Update unread count after reading
    console.log('\n7️⃣ Updating unread count after reading...');
    await sequelize.query(
      `UPDATE unread_counters 
       SET unread_count = GREATEST(0, unread_count - 1), updated_at = NOW()
       WHERE conversation_id = ? AND user_id = ?`,
      { replacements: [conversation.id, receiver.id] }
    );
    console.log('   ✅ Unread count decremented');
    
    // Step 8: Final verification
    console.log('\n8️⃣ Final verification...');
    const [finalCounters] = await sequelize.query(
      'SELECT * FROM unread_counters WHERE conversation_id = ?',
      { replacements: [conversation.id] }
    );
    console.log('   Final unread counters:', finalCounters);
    
    const [finalUnreadMessages] = await sequelize.query(
      `SELECT COUNT(*) as unread_count 
       FROM messages 
       WHERE conversation_id = ? AND is_read = 0`,
      { replacements: [conversation.id] }
    );
    console.log('   Final actual unread messages:', finalUnreadMessages);
    
    // Step 9: Test sync mechanism
    console.log('\n9️⃣ Testing sync mechanism...');
    const [syncCheck] = await sequelize.query(
      `SELECT 
         uc.user_id,
         uc.unread_count as counter_value,
         COALESCE(actual.unread_count, 0) as actual_value,
         (uc.unread_count - COALESCE(actual.unread_count, 0)) as difference
       FROM unread_counters uc
       LEFT JOIN (
         SELECT 
           conversation_id,
           COUNT(*) as unread_count
         FROM messages 
         WHERE conversation_id = ? AND is_read = 0
         GROUP BY conversation_id
       ) actual ON uc.conversation_id = actual.conversation_id
       WHERE uc.conversation_id = ?`,
      { replacements: [conversation.id, conversation.id] }
    );
    console.log('   Sync check results:', syncCheck);
    
    console.log('\n✅ Test completed successfully!');
    console.log('=' .repeat(50));
    
  } catch (error) {
    console.error('❌ Test failed:', error);
  } finally {
    await sequelize.close();
  }
}

// Run the test
testUnreadCountFunctionality();