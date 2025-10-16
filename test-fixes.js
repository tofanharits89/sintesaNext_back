/**
 * Test script to verify both fixes:
 * 1. Sequelize association error with recipient alias 
 * 2. Unread count query type mismatch error
 * 
 * Run this with: node test-fixes.js
 */

import sequelize from './src/config/sequelize.js';
import { MessageService } from './src/modules/messaging/services/messageService.js';
import { UnreadCountService } from './src/services/UnreadCountService.js';

async function testFixes() {
  try {
    console.log('🧪 Testing messaging system fixes...');
    
    // Initialize database connection
    await sequelize.authenticate();
    console.log('✅ Database connected');
    
    // Test data
    const testConversationId = 'e3f753a3-cdd5-477c-a5a9-ee927cf80f72';
    const testSenderId = 'dbb86b78-ecfe-47b7-bad9-3e40e199fd6e';
    const testRecipientId = '2a7d8f54-d650-48a2-9712-dbf7d0120dfa';
    
    console.log('\n🔧 Testing Fix 1: Sequelize association error (recipient alias)');
    console.log('This tests that messages can be created without recipient association error');
    
    const messageService = new MessageService();
    
    try {
      // Create a test message
      const result = await messageService.createMessage({
        conversationId: testConversationId,
        senderId: testSenderId,
        recipientId: testRecipientId,
        content: 'Test message for association fix ' + Date.now(),
        senderRole: 'user',
        messageHash: MessageService.generateMessageHash('association-test', testSenderId, Date.now())
      });
      
      console.log('✅ Message created successfully without association error:', {
        messageId: result.message.id,
        senderType: result.message.sender_type,
        hasSender: !!result.message.sender,
        content: result.message.content.substring(0, 30) + '...'
      });
      
    } catch (error) {
      console.log('❌ Fix 1 failed - Association error still occurs:', error.message);
    }
    
    console.log('\n🔧 Testing Fix 2: Unread count query type mismatch');
    console.log('This tests that unread counts can be computed without boolean=integer error');
    
    try {
      // Test unread count computation
      const unreadResult = await UnreadCountService.getConversationUnreadCounts(
        testRecipientId,
        [testConversationId]
      );
      
      console.log('✅ Unread counts computed successfully:', {
        total: unreadResult.total,
        conversationCount: Object.keys(unreadResult.byConversation).length,
        sampleCount: unreadResult.byConversation[testConversationId] || 0
      });
      
    } catch (error) {
      console.log('❌ Fix 2 failed - Unread count computation error:', error.message);
    }
    
    console.log('\n🎉 Fix testing completed!');
    console.log('If both tests passed, the fixes are working correctly.');
    
  } catch (error) {
    console.error('❌ Test setup failed:', error.message);
    console.error('Stack:', error.stack);
  } finally {
    await sequelize.close();
    console.log('🔌 Database connection closed');
  }
}

// Run the test
testFixes().catch(console.error);