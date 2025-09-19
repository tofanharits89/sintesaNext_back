const axios = require("axios");
const io = require("socket.io-client");

const BASE_URL = "http://localhost:88/api/v1";
const SOCKET_URL = "http://localhost:88";

// Test users
const users = {
  superadmin: { username: "superadmin", password: "superadmin123" },
  user1: { username: "user1", password: "user123" },
  user2: { username: "user2", password: "user123" },
};

let tokens = {};
let sockets = {};
let csrfToken = "";

// Helper function to get CSRF token
async function getCSRFToken() {
  try {
    const response = await axios.get(`${BASE_URL}/csrf-token`, {
      withCredentials: true
    });
    
    const token = response.data.token;
    const cookies = response.headers['set-cookie'] || [];
    
    // Extract cookie header for subsequent requests
    const cookieHeader = cookies.map(cookie => cookie.split(';')[0]).join('; ');
    
    return { token, cookieHeader };
  } catch (error) {
    console.error('Failed to get CSRF token:', error.message);
    throw error;
  }
}

// Helper function to login user
async function loginUser(username, password, csrfToken, cookieHeader) {
  try {
    const response = await axios.post(`${BASE_URL}/auth/login`, {
      username,
      password
    }, {
      headers: {
        'Cookie': cookieHeader,
        'X-CSRF-Token': csrfToken
      },
      withCredentials: true
    });
    
    if (response.data.success) {
      const user = response.data.data?.user;
      // Extract cookies from response headers and merge with existing cookies
      const setCookieHeaders = response.headers['set-cookie'] || [];
      const newCookies = setCookieHeaders.map(cookie => cookie.split(';')[0]);
      
      // Combine existing cookies with new session cookies
      const existingCookies = cookieHeader ? cookieHeader.split('; ') : [];
      const allCookies = [...existingCookies, ...newCookies];
      
      // Remove duplicates by cookie name
      const cookieMap = {};
      allCookies.forEach(cookie => {
        const [name, value] = cookie.split('=');
        if (name && value) {
          cookieMap[name] = `${name}=${value}`;
        }
      });
      
      const userCookies = Object.values(cookieMap).join('; ');
      console.log(`✅ Login successful for ${username}`);
      return { cookies: userCookies, user };
    } else {
      throw new Error('Login failed: ' + response.data.message);
    }
  } catch (error) {
    console.error(`❌ Login failed for ${username}:`, error.response?.data?.message || error.message);
    throw error;
  }
}

// Helper function to create socket connection
function createSocket(username, token) {
  return new Promise((resolve, reject) => {
    const socket = io(SOCKET_URL, {
      auth: { token },
      transports: ["websocket", "polling"],
    });

    socket.on("connect", () => {
      console.log(`✅ ${username} socket connected`);
      sockets[username] = socket;
      resolve(socket);
    });

    socket.on("connect_error", (error) => {
      console.error(`❌ ${username} socket connection failed:`, error.message);
      reject(error);
    });

    // Listen for unread count updates
    socket.on("unread_count_updated", (data) => {
      console.log(`📊 ${username} received unread count update:`, data);
    });

    // Listen for message events
    socket.on("message:received", (data) => {
      console.log(
        `📨 ${username} received message:`,
        data.message?.content?.substring(0, 50) + "..."
      );
    });
  });
}

// Helper function to create conversation
async function createConversation(creatorToken, participantIds, title = 'Test Conversation', csrfToken, cookieHeader) {
  try {
    const response = await axios.post(`${BASE_URL}/conversations`, {
      participantIds,
      title
    }, {
      headers: {
        'Authorization': `Bearer ${creatorToken}`,
        'Content-Type': 'application/json',
        'Cookie': cookieHeader,
        'X-CSRF-Token': csrfToken
      },
      withCredentials: true
    });
    
    console.log(`✅ Conversation created: ${response.data.data.id}`);
    return response.data.data;
  } catch (error) {
    console.error('❌ Failed to create conversation:', error.response?.data?.message || error.message);
    throw error;
  }
}

// Helper function to get conversations
async function getConversations(username) {
  try {
    const response = await axios.get(`${BASE_URL}/conversations`, {
      headers: {
        Authorization: `Bearer ${tokens[username]}`,
        "X-CSRF-Token": csrfToken,
      },
    });
    return response.data.conversations || [];
  } catch (error) {
    console.error(
      `❌ Failed to get conversations for ${username}:`,
      error.message
    );
    return [];
  }
}

// Helper function to send message
async function sendMessage(userCookies, conversationId, content, csrfToken, recipientId = null) {
  try {
    const payload = {
      content
    };
    
    // If conversationId is provided, use it; otherwise, use recipientId for new conversation
    if (conversationId) {
      payload.conversationId = conversationId;
    } else if (recipientId) {
      payload.recipientId = recipientId;
    }
    
    const response = await axios.post(`${BASE_URL}/messaging/send`, payload, {
      headers: {
        'Content-Type': 'application/json',
        'Cookie': userCookies,
        'X-CSRF-Token': csrfToken
      },
      withCredentials: true
    });
    
    console.log(`✅ Message sent: ${response.data.data.message.id}`);
    return response.data.data;
  } catch (error) {
    console.error('❌ Failed to send message:', error.response?.data?.error || error.message);
    throw error;
  }
}

// Helper function to get messages in a conversation
async function getMessages(userCookies, conversationId, csrfToken) {
  try {
    const response = await axios.get(`${BASE_URL}/messaging/conversations/${conversationId}/messages`, {
      headers: {
        'Cookie': userCookies,
        'X-CSRF-Token': csrfToken
      },
      withCredentials: true
    });
    
    return response.data.data?.messages || [];
  } catch (error) {
    console.error('❌ Failed to get messages:', error.response?.data?.error || error.message);
    return [];
  }
}

// Helper function to mark messages as read
async function markAsRead(userCookies, conversationId, csrfToken) {
  try {
    // First get all messages in the conversation
    const messages = await getMessages(userCookies, conversationId, csrfToken);
    const messageIds = messages.map(msg => msg.id);
    
    const response = await axios.put(`${BASE_URL}/messaging/conversations/${conversationId}/read`, {
      messageIds: messageIds
    }, {
      headers: {
        'Content-Type': 'application/json',
        'Cookie': userCookies,
        'X-CSRF-Token': csrfToken
      },
      withCredentials: true
    });
    
    console.log(`✅ Messages marked as read for conversation: ${conversationId} (${messageIds.length} messages)`);
    return response.data;
  } catch (error) {
    console.error('❌ Failed to mark messages as read:', error.response?.data?.error || error.message);
    throw error;
  }
}

// Helper function to get unread count
async function getUnreadCount(userCookies, csrfToken, username) {
  try {
    const response = await axios.get(`${BASE_URL}/messaging/unread-count`, {
      headers: {
        'Cookie': userCookies,
        'X-CSRF-Token': csrfToken
      },
      withCredentials: true
    });
    
    const total = response.data.data?.total || 0;
    const byConversation = response.data.data?.byConversation || {};
    console.log(`📊 ${username} unread count: ${total} (by conversation: ${JSON.stringify(byConversation)})`);
    return { total, byConversation };
  } catch (error) {
    console.error('❌ Failed to get unread count:', error.response?.data?.error || error.message);
    throw error;
  }
}

// Main test function
async function runUnreadCountTest() {
  try {
    console.log("🚀 Starting Unread Count Test\n");

    // Step 1: Get CSRF token
    console.log("1. Getting CSRF token...");
    const { token: csrfTokenValue, cookieHeader } = await getCSRFToken();
    csrfToken = csrfTokenValue;
    console.log('✅ CSRF token obtained:', csrfToken.substring(0, 10) + '...');

    // Step 2: Login users (try multiple users that might exist)
    console.log("\n2. Logging in users...");
    const usersToTry = [
        { username: 'doni', password: 'doni' },
        { username: 'topik', password: 'topik' },
        { username: 'testuser', password: 'testpass123' },
        { username: 'user', password: '123456' },
        { username: 'superadmin', password: 'password' },
        { username: 'user1', password: 'password' }
    ];
    
    let loggedInUsers = [];
    const userIds = {};
    
    for (const user of usersToTry) {
      try {
        console.log(`🔑 Trying user: ${user.username}`);
        const loginResponse = await loginUser(user.username, user.password, csrfToken, cookieHeader);
        tokens[user.username] = loginResponse.cookies;
        userIds[user.username] = loginResponse.user.id;
        loggedInUsers.push(user.username);
        console.log(`✅ Successfully logged in: ${user.username} (ID: ${loginResponse.user.id})`);
        if (loggedInUsers.length >= 2) break; // We need at least 2 users for testing
      } catch (error) {
        console.log(`❌ Failed to login ${user.username}:`, error.message);
      }
    }
    
    if (loggedInUsers.length < 2) {
      throw new Error('Need at least 2 users to test unread count functionality');
    }
    
    const [user1, user2] = loggedInUsers;
    console.log(`📋 Using users for test: ${user1} and ${user2}`);

    // Step 3: Create socket connections
    console.log("\n3. Creating socket connections...");
    // For this test, we'll focus on API calls rather than socket connections
    
    // Step 4: Send a message from user1 to user2 (this will create conversation automatically)
    console.log("\n4. Sending message from", user1, "to", user2, "(will create conversation)...");
    const messageResponse = await sendMessage(tokens[user1], null, "Hello from " + user1, csrfToken, userIds[user2]);
    console.log("✅ Message sent:", messageResponse.message.id);
    const conversationId = messageResponse.conversation?.id || messageResponse.conversationId;
    console.log("✅ Conversation created:", conversationId);
    
    const testConversation = { id: conversationId };

    // Step 5: Get initial unread counts
    console.log("\n5. Getting initial unread counts...");
    await getUnreadCount(tokens[user1], csrfToken, user1);
    await getUnreadCount(tokens[user2], csrfToken, user2);

    // Step 6: Send test messages
    console.log("\n6. Sending test messages...");
    await sendMessage(tokens[user1], testConversation.id, `Another message from ${user1}!`, csrfToken);

    // Step 7: Check unread counts after sending messages
    console.log("\n7. Checking unread counts after sending messages...");
    await getUnreadCount(tokens[user1], csrfToken, user1);
    await getUnreadCount(tokens[user2], csrfToken, user2);

    // Step 8: Mark conversation as read
    console.log("\n8. Marking conversation as read...");
    await markAsRead(tokens[user2], testConversation.id, csrfToken);
    await new Promise((resolve) => setTimeout(resolve, 1000));

    // Step 9: Check unread counts after marking as read
    console.log("\n9. Checking unread counts after marking as read...");
    await getUnreadCount(tokens[user1], csrfToken, user1);
    await getUnreadCount(tokens[user2], csrfToken, user2);

    // Step 10: Send another message to test again
    console.log("\n10. Sending another message...");
    await sendMessage(tokens[user1], testConversation.id, "Third test message", csrfToken);

    // Step 11: Mark conversation as read again
    console.log("\n11. Marking conversation as read again...");
    await markAsRead(tokens[user2], testConversation.id, csrfToken);

    // Step 12: Final unread count check
    console.log("\n12. Final unread count check...");
    await getUnreadCount(tokens[user1], csrfToken, user1);
    await getUnreadCount(tokens[user2], csrfToken, user2);

    console.log("\n✅ Unread count test completed successfully!");
  } catch (error) {
    console.error("❌ Test failed:", error.message);
  } finally {
    // Cleanup
    console.log("\n🧹 Cleaning up...");
    Object.values(sockets).forEach((socket) => {
      if (socket && socket.connected) {
        socket.disconnect();
      }
    });
    if (typeof process.env.JEST_WORKER_ID === 'undefined') {
      process.exit(0);
    }
  }
}

// Run the test
runUnreadCountTest();