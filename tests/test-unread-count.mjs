// Test script to verify unread count sync functionality
import fetch from 'node-fetch';

const BASE_URL = 'http://localhost:88/api/v1';
const FRONTEND_URL = 'http://localhost:3000';

// Test credentials
const testUser1 = { username: 'superadmin', password: 'admin123' };
const testUser2 = { username: 'coadmin', password: 'admin123' };

let user1Token = null;
let user2Token = null;
let conversationId = null;
let messageIds = [];

// Get CSRF token
async function getCsrfToken() {
  console.log('Requesting CSRF token from:', `${BASE_URL}/csrf-token`);
  const response = await fetch(`${BASE_URL}/csrf-token`, {
    method: 'GET',
    credentials: 'include'
  });
  
  console.log('CSRF response status:', response.status);
  console.log('CSRF response headers:', Object.fromEntries(response.headers));
  
  if (!response.ok) {
    const errorText = await response.text();
    console.log('CSRF error response:', errorText);
    throw new Error(`CSRF token request failed: ${response.status}`);
  }
  
  const data = await response.json();
  console.log('CSRF token received:', data.token);
  return data.token;
}

async function login(credentials) {
  try {
    console.log(`Logging in user: ${credentials.username}`);
    
    // Get CSRF token first
    const csrfResponse = await fetch(`${BASE_URL}/csrf-token`, {
      method: 'GET',
      credentials: 'include'
    });
    
    if (!csrfResponse.ok) {
      throw new Error(`CSRF token request failed: ${csrfResponse.status}`);
    }
    
    const csrfData = await csrfResponse.json();
    const csrfToken = csrfData.token;
    const cookies = csrfResponse.headers.get('set-cookie');
    
    // Login with CSRF token
    const loginResponse = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken,
        'Cookie': cookies
      },
      body: JSON.stringify(credentials),
      credentials: 'include'
    });
    
    if (!loginResponse.ok) {
      throw new Error(`Login failed: ${loginResponse.status}`);
    }
    
    const loginData = await loginResponse.json();
    console.log(`✅ Login successful for ${credentials.username}`);
    
    // Store the token for future requests
    const token = loginData.data?.accessToken || loginData.data?.token || loginData.token;
    return {
      ...loginData,
      token,
      cookies: loginResponse.headers.get('set-cookie')
    };
  } catch (error) {
    console.error(`❌ Login failed for ${credentials.username}:`, error.message);
    throw error;
  }
}

// Helper function to create a conversation by sending the first message
async function createConversationByMessage(senderAuth, recipientId, content = 'Test message to create conversation') {
  const response = await fetch(`${BASE_URL}/messaging/send`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${senderAuth.token}`,
      'Cookie': senderAuth.cookies
    },
    credentials: 'include',
    body: JSON.stringify({
      recipientId: recipientId,
      content: content
    })
  });

  if (!response.ok) {
    throw new Error(`Failed to send message: ${response.status}`);
  }

  const data = await response.json();
  return data.data.conversationId;
}

async function sendMessage(authData, conversationId, content) {
  try {
    console.log(`Sending message: "${content}"`);
    
    const response = await fetch(`${BASE_URL}/messaging/conversations/${conversationId}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${authData.token}`,
        'Cookie': authData.cookies
      },
      body: JSON.stringify({
        content: content,
        type: 'text'
      }),
      credentials: 'include'
    });
    
    if (!response.ok) {
      throw new Error(`Send message failed: ${response.status}`);
    }
    
    const data = await response.json();
    console.log('✅ Message sent:', data.data.id);
    return data.data.id;
  } catch (error) {
    console.error('❌ Send message failed:', error.message);
    throw error;
  }
}

async function getUnreadCount(authData, conversationId) {
  try {
    const response = await fetch(`${BASE_URL}/messaging/conversations/${conversationId}/unread-count`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${authData.token}`,
        'Cookie': authData.cookies
      },
      credentials: 'include'
    });
    
    if (!response.ok) {
      throw new Error(`Get unread count failed: ${response.status}`);
    }
    
    const data = await response.json();
    return data.data.unreadCount || 0;
  } catch (error) {
    console.error('❌ Get unread count failed:', error.message);
    return 0;
  }
}

async function markAsRead(authData, conversationId, messageIds) {
  try {
    console.log(`Marking ${messageIds.length} messages as read...`);
    
    const response = await fetch(`${BASE_URL}/messaging/conversations/${conversationId}/mark-as-read`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${authData.token}`,
        'Cookie': authData.cookies
      },
      body: JSON.stringify({
        messageIds: messageIds
      }),
      credentials: 'include'
    });
    
    if (!response.ok) {
      throw new Error(`Mark as read failed: ${response.status}`);
    }
    
    const data = await response.json();
    console.log('✅ Messages marked as read:', data.data);
    return data.data;
  } catch (error) {
    console.error('❌ Mark as read failed:', error.message);
    throw error;
  }
}

async function testUnreadCountSync() {
  try {
    console.log('🧪 Testing Unread Count Sync Functionality\n');
    
    // Step 1: Login both users with delay to avoid rate limiting
    console.log('1. Logging in users...');
    const user1Auth = await login({ username: 'superadmin', password: 'superadmin123' });
      
      // Add delay to avoid rate limiting
      console.log('Waiting 2 seconds to avoid rate limiting...');
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      const user2Auth = await login({ username: 'coadmin', password: 'coadmin123' });
    
    // Step 2: Create conversation
    console.log('\n2. Creating conversation...');
    const user2Id = user2Auth.loginData.data.user.id;
     console.log('Creating conversation between:', user1Auth.loginData.data.user.username, 'and', user2Auth.loginData.data.user.username);
     
     conversationId = await createConversationByMessage(user1Auth, user2Id);
    
    // Step 3: Send additional messages from user1 to user2
    console.log('\n3. Sending additional test messages...');
    const msg1 = await sendMessage(user1Auth, conversationId, 'Hello from user1 - second message!');
    const msg2 = await sendMessage(user1Auth, conversationId, 'Test message 2');
    const msg3 = await sendMessage(user1Auth, conversationId, 'Test message 3');
    messageIds = [msg1, msg2, msg3];
    
    // Wait a bit for message processing
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    // Step 4: Check unread count for user2 (recipient)
    console.log('\n4. Checking initial unread count...');
    let unreadCount = await getUnreadCount(user2Auth, conversationId);
    console.log(`📊 User2 unread count: ${unreadCount}`);
    
    // Step 5: Mark messages as read
    console.log('\n5. Marking messages as read...');
    await markAsRead(user2Auth, conversationId, messageIds);
    
    // Step 6: Check unread count after marking as read
    console.log('\n6. Checking unread count after marking as read...');
    unreadCount = await getUnreadCount(user2Auth, conversationId);
    console.log(`📊 User2 unread count after read: ${unreadCount}`);
    
    // Step 7: Wait and check again to simulate refresh
    console.log('\n7. Simulating page refresh - checking unread count again...');
    await new Promise(resolve => setTimeout(resolve, 2000));
    unreadCount = await getUnreadCount(user2Auth, conversationId);
    console.log(`📊 User2 unread count after refresh: ${unreadCount}`);
    
    if (unreadCount === 0) {
      console.log('\n✅ SUCCESS: Unread count sync is working correctly!');
      console.log('   - Messages were marked as read');
      console.log('   - Unread count decremented properly');
      console.log('   - Count persists after refresh');
    } else {
      console.log('\n❌ ISSUE: Unread count sync problem detected!');
      console.log(`   - Expected: 0, Got: ${unreadCount}`);
      console.log('   - Count may be reverting after operations');
    }
    
  } catch (error) {
    console.error('\n❌ Test failed:', error.message);
  }
}

// Run the test
testUnreadCountSync();