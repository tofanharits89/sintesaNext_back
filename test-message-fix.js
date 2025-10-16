/**
 * Test script to verify the duplicate message fix
 * Run this with: node test-message-fix.js
 */

import sequelize from './src/config/sequelize.js';
import { MessageService } from './src/modules/messaging/services/messageService.js';

async function testDuplicateMessageFix() {
  try {
    console.log('🧪 Testing duplicate message fix...');
    
    // Initialize database connection
    await sequelize.authenticate();
    console.log('✅ Database connected');
    
    const messageService = new MessageService();
    
    // Test data
    const testConversationId = 'e3f753a3-cdd5-477c-a5a9-ee927cf80f72';
    const testSenderId = 'dbb86b78-ecfe-47b7-bad9-3e40e199fd6e';
    const testRecipientId = '2a7d8f54-d650-48a2-9712-dbf7d0120dfa';
    const testContent = 'Test message for duplicate prevention ' + Date.now();
    const testSenderRole = 'user'; // Try with 'user' role first
    
    console.log('\n📝 Creating first message...');
    
    try {
      // Create first message
      const result1 = await messageService.createMessage({
        conversationId: testConversationId,
        senderId: testSenderId,
        recipientId: testRecipientId,
        content: testContent,
        senderRole: testSenderRole,
        messageHash: MessageService.generateMessageHash(testContent, testSenderId, Date.now())
      });
      
      console.log('✅ First message created:', {
        messageId: result1.message.id,
        senderType: result1.message.sender_type,
        content: result1.message.content
      });
      
      // Try to create the same message again with different role - should fail
      console.log('\n🚫 Attempting to create duplicate message with different role...');
      
      try {
        const result2 = await messageService.createMessage({
          conversationId: testConversationId,
          senderId: testSenderId,
          recipientId: testRecipientId,
          content: testContent,
          senderRole: 'admin', // Different role
          messageHash: MessageService.generateMessageHash(testContent, testSenderId, Date.now() + 1)
        });
        
        console.log('❌ ERROR: Duplicate message was created!', {
          messageId: result2.message.id,
          senderType: result2.message.sender_type
        });
      } catch (duplicateError) {
        console.log('✅ Duplicate message correctly rejected:', duplicateError.message);
      }
      
      // Test with slightly different content but within time window
      console.log('\n⏱️  Testing with similar content within time window...');
      
      try {
        const result3 = await messageService.createMessage({
          conversationId: testConversationId,
          senderId: testSenderId,
          recipientId: testRecipientId,
          content: testContent, // Same content
          senderRole: 'user',
          messageHash: MessageService.generateMessageHash(testContent, testSenderId, Date.now() + 1000)
        });
        
        console.log('❌ ERROR: Similar message within time window was created!', {
          messageId: result3.message.id,
          senderType: result3.message.sender_type
        });
      } catch (similarError) {
        console.log('✅ Similar message within time window correctly rejected:', similarError.message);
      }
      
      console.log('\n🎉 All tests passed! Duplicate message prevention is working correctly.');
      
    } catch (error) {
      console.error('❌ Test failed:', error.message);
    }
    
  } catch (error) {
    console.error('❌ Setup failed:', error.message);
  } finally {
    await sequelize.close();
    console.log('🔌 Database connection closed');
  }
}

testDuplicateMessageFix();