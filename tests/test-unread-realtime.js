import mysql from 'mysql2/promise';
import axios from 'axios';
import { io } from 'socket.io-client';

// Test configuration
const API_BASE = 'http://localhost:88/api/v1';
const SOCKET_URL = 'http://localhost:88';
const DB_CONFIG = {
  host: 'localhost',
  port: 3399,
  user: 'root',
  password: 'pdpsipa2025',
  database: 'v3_next'
};

// Test users (replace with actual user IDs from your database)
const TEST_USERS = {
  user1: 'c961b27c-24cc-4e66-a295-aa7fec2b430b', // legend
  user2: '2a7d8f54-d650-48a2-9712-dbf7d0120dfa'  // topik
};

const TEST_CONVERSATION = '58e738cb-bc18-4a02-b814-76a4f0360a9c';

async function testUnreadCountFunctionality() {
  console.log('🧪 Starting Unread Count Real-time Test\n');
  
  const connection = await mysql.createConnection(DB_CONFIG);
  
  try {
    // Step 1: Check current database state
    console.log('📊 Current Database State:');
    const [counters] = await connection.execute(
      'SELECT * FROM unread_counters WHERE user_id = ? AND conversation_id = ?',
      [TEST_USERS.user1, TEST_CONVERSATION]
    );
    console.log('Unread counters:', counters);
    
    const [messages] = await connection.execute(
      'SELECT id, sender_id, recipient_id, is_read, created_at FROM messages WHERE conversation_id = ? AND recipient_id = ? ORDER BY created_at DESC LIMIT 5',
      [TEST_CONVERSATION, TEST_USERS.user1]
    );
    console.log('Recent messages for user1:', messages.length, 'messages');
    console.log('Unread messages:', messages.filter(m => m.is_read === 0).length);
    
    // Step 2: Test API endpoint for unread counts
    console.log('\n🔍 Testing API Endpoint:');
    try {
      const response = await axios.get(`${API_BASE}/messaging/unread-count`, {
        headers: {
          'user-id': TEST_USERS.user1
        }
      });
      console.log('API Response:', response.data);
    } catch (error) {
      console.error('API Error:', error.response?.data || error.message);
    }
    
    // Step 3: Test Socket.IO real-time updates
    console.log('\n🔌 Testing Socket.IO Real-time Updates:');
    
    const socket = io(SOCKET_URL, {
      transports: ['websocket'],
      query: {
        userId: TEST_USERS.user1,
        username: 'test-user'
      }
    });
    
    // Listen for unread count updates
    socket.on('unread:count:updated', (data) => {
      console.log('📨 Received unread count update:', data);
    });
    
    socket.on('connect', () => {
      console.log('✅ Socket connected:', socket.id);
      
      // Join conversation
      socket.emit('conversation:join', {
        conversationId: TEST_CONVERSATION,
        userId: TEST_USERS.user1
      });
      
      console.log('🏠 Joined conversation:', TEST_CONVERSATION);
    });
    
    // Step 4: Simulate message read action
    console.log('\n📖 Simulating message read action...');
    
    // Mark some messages as read
    const [unreadMessages] = await connection.execute(
      'SELECT id FROM messages WHERE conversation_id = ? AND recipient_id = ? AND is_read = 0 LIMIT 2',
      [TEST_CONVERSATION, TEST_USERS.user1]
    );
    
    if (unreadMessages.length > 0) {
      const messageId = unreadMessages[0].id;
      console.log('Marking message as read:', messageId);
      
      await connection.execute(
        'UPDATE messages SET is_read = 1 WHERE id = ?',
        [messageId]
      );
      
      // Emit socket event to trigger real-time update
      socket.emit('message:read', {
        messageId: messageId,
        conversationId: TEST_CONVERSATION,
        userId: TEST_USERS.user1
      });
      
      console.log('✅ Message marked as read, socket event emitted');
    } else {
      console.log('ℹ️  No unread messages to mark as read');
    }
    
    // Step 5: Wait for real-time updates and check final state
    console.log('\n⏳ Waiting for real-time updates...');
    await new Promise(resolve => setTimeout(resolve, 3000));
    
    // Check final state
    console.log('\n📊 Final Database State:');
    const [finalCounters] = await connection.execute(
      'SELECT * FROM unread_counters WHERE user_id = ? AND conversation_id = ?',
      [TEST_USERS.user1, TEST_CONVERSATION]
    );
    console.log('Final unread counters:', finalCounters);
    
    const [finalMessages] = await connection.execute(
      'SELECT COUNT(*) as unread_count FROM messages WHERE conversation_id = ? AND recipient_id = ? AND is_read = 0',
      [TEST_CONVERSATION, TEST_USERS.user1]
    );
    console.log('Actual unread messages:', finalMessages[0].unread_count);
    
    // Step 6: Test consistency
    const expectedCount = finalMessages[0].unread_count;
    const storedCount = finalCounters[0]?.unread_count || 0;
    
    console.log('\n🎯 Consistency Check:');
    console.log(`Expected: ${expectedCount}, Stored: ${storedCount}`);
    
    if (expectedCount === storedCount) {
      console.log('✅ Unread counts are consistent!');
    } else {
      console.log('❌ Unread counts are inconsistent!');
      
      // Try to sync
      console.log('🔄 Attempting to sync...');
      try {
        const syncResponse = await axios.post(`${API_BASE}/messaging/admin/check-unread-consistency`, {}, {
          headers: {
            'user-id': TEST_USERS.user1
          }
        });
        console.log('Sync result:', syncResponse.data);
      } catch (error) {
        console.error('Sync error:', error.response?.data || error.message);
      }
    }
    
    socket.disconnect();
    console.log('\n🏁 Test completed!');
    
  } catch (error) {
    console.error('❌ Test failed:', error);
  } finally {
    await connection.end();
  }
}

// Run the test
testUnreadCountFunctionality().catch(console.error);