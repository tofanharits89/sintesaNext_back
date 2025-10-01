import { io } from 'socket.io-client';
import mysql from 'mysql2/promise';

// Test configuration
const SOCKET_URL = 'http://localhost:88';
const DB_CONFIG = {
  host: 'localhost',
  port: 3399,
  user: 'root',
  password: 'pdpsipa2025',
  database: 'v3_next'
};

const TEST_USER = 'c961b27c-24cc-4e66-a295-aa7fec2b430b'; // legend
const TEST_CONVERSATION = '58e738cb-bc18-4a02-b814-76a4f0360a9c';

async function testSocketUnreadUpdates() {
  console.log('🔌 Testing Socket.IO Unread Count Updates\n');
  
  const connection = await mysql.createConnection(DB_CONFIG);
  
  try {
    // Get initial state
    const [initialMessages] = await connection.execute(
      'SELECT COUNT(*) as count FROM messages WHERE conversation_id = ? AND recipient_id = ? AND is_read = 0',
      [TEST_CONVERSATION, TEST_USER]
    );
    console.log('📊 Initial unread count:', initialMessages[0].count);
    
    // Create socket connection
    const socket = io(SOCKET_URL, {
      transports: ['websocket'],
      query: {
        userId: TEST_USER,
        username: 'test-legend'
      }
    });
    
    let updateReceived = false;
    
    // Listen for unread count updates
    socket.on('unread:count:updated', (data) => {
      console.log('📨 Received unread count update:', data);
      updateReceived = true;
    });
    
    socket.on('message:new', (data) => {
      console.log('📩 Received new message:', data.id);
    });
    
    socket.on('connect', async () => {
      console.log('✅ Socket connected:', socket.id);
      
      // Join conversation
      socket.emit('conversation:join', {
        conversationId: TEST_CONVERSATION,
        userId: TEST_USER
      });
      
      console.log('🏠 Joined conversation:', TEST_CONVERSATION);
      
      // Wait a bit for connection to stabilize
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      // Test 1: Mark a message as read
      console.log('\n📖 Test 1: Marking message as read...');
      const [unreadMessages] = await connection.execute(
        'SELECT id FROM messages WHERE conversation_id = ? AND recipient_id = ? AND is_read = 0 LIMIT 1',
        [TEST_CONVERSATION, TEST_USER]
      );
      
      if (unreadMessages.length > 0) {
        const messageId = unreadMessages[0].id;
        console.log('Marking message as read:', messageId);
        
        // Update database
        await connection.execute(
          'UPDATE messages SET is_read = 1 WHERE id = ?',
          [messageId]
        );
        
        // Emit socket event
        socket.emit('message:read', {
          messageId: messageId,
          conversationId: TEST_CONVERSATION,
          userId: TEST_USER
        });
        
        console.log('✅ Message marked as read, socket event emitted');
      } else {
        console.log('ℹ️  No unread messages to mark as read');
      }
      
      // Wait for real-time updates
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      // Test 2: Send a new message to trigger unread count increase
      console.log('\n📝 Test 2: Sending new message...');
      socket.emit('message:send', {
        conversationId: TEST_CONVERSATION,
        senderId: '2a7d8f54-d650-48a2-9712-dbf7d0120dfa', // topik
        recipientId: TEST_USER,
        content: 'Test message for unread count - ' + Date.now(),
        messageType: 'text'
      });
      
      console.log('✅ New message sent via socket');
      
      // Wait for real-time updates
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      // Check final state
      const [finalMessages] = await connection.execute(
        'SELECT COUNT(*) as count FROM messages WHERE conversation_id = ? AND recipient_id = ? AND is_read = 0',
        [TEST_CONVERSATION, TEST_USER]
      );
      console.log('\n📊 Final unread count:', finalMessages[0].count);
      
      // Check if we received socket updates
      console.log('\n🎯 Socket Update Status:');
      if (updateReceived) {
        console.log('✅ Received real-time unread count updates!');
      } else {
        console.log('❌ No real-time unread count updates received');
      }
      
      socket.disconnect();
      console.log('\n🏁 Socket test completed!');
    });
    
    socket.on('connect_error', (error) => {
      console.error('❌ Socket connection error:', error);
      socket.disconnect();
    });
    
    // Wait for test to complete
    await new Promise(resolve => setTimeout(resolve, 8000));
    
  } catch (error) {
    console.error('❌ Test failed:', error);
  } finally {
    await connection.end();
  }
}

// Run the test
testSocketUnreadUpdates().catch(console.error);