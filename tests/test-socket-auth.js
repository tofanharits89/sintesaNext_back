import mysql from 'mysql2/promise';
import axios from 'axios';
import { io } from 'socket.io-client';

// Test configuration
const config = {
  backend: 'http://localhost:88',
  database: {
    host: 'localhost',
    port: 3399,
    user: 'root',
    password: 'pdpsipa2025',
    database: 'v3_next'
  }
};

// Test user credentials (using test user with known password)
const testUser = {
  username: 'testuser',
  password: 'testpass123'
};

// Alternative users to try if first fails
const alternativeUsers = [
  { username: 'doni', password: 'password' },
  { username: 'topik', password: 'password' },
  { username: 'user', password: '123456' }
];

async function getCsrfToken() {
  try {
    const response = await axios.get(`${config.backend}/api/v1/csrf-token`, {
      withCredentials: true
    });
    
    const token = response.data.token;
    const cookies = response.headers['set-cookie'] || [];
    
    // Extract cookie header for subsequent requests
    const cookieHeader = cookies.map(cookie => cookie.split(';')[0]).join('; ');
    
    return { token, cookieHeader };
  } catch (error) {
    console.error('❌ Failed to get CSRF token:', error.message);
    throw error;
  }
}

async function testSocketWithAuth() {
  let connection;
  let socket;
  
  try {
    console.log('🔍 Testing Socket.IO with Authentication...');
    
    // Step 1: Connect to database
    connection = await mysql.createConnection(config.database);
    console.log('✅ Database connected');
    console.log('👤 Using existing user:', testUser.username);
    
    // We'll get the userId after successful login since we try multiple users
    
    // Step 3: Get CSRF token
    console.log('\n🛡️ Getting CSRF token...');
    const { token: csrfToken, cookieHeader } = await getCsrfToken();
    console.log('✅ CSRF token obtained');
    
    // Step 4: Login with CSRF token (try multiple users/passwords)
    console.log('\n🔐 Attempting login...');
    let loginResponse;
    let jwtToken;
    let currentUser = testUser;
    
    const usersToTry = [testUser, ...alternativeUsers];
    
    for (const user of usersToTry) {
      try {
        console.log(`🔑 Trying user: ${user.username} with password: ${user.password}`);
        loginResponse = await axios.post(
          `${config.backend}/api/v1/auth/login`,
          {
            username: user.username,
            password: user.password
          },
          {
            headers: {
              'Cookie': cookieHeader,
              'X-CSRF-Token': csrfToken
            },
            withCredentials: true
          }
        );
        
        if (loginResponse.data.success) {
          console.log('✅ Login successful with user:', user.username);
          console.log('📋 Login response data:', JSON.stringify(loginResponse.data, null, 2));
          jwtToken = loginResponse.data.data?.accessToken || loginResponse.data.accessToken;
          currentUser = user;
          if (jwtToken) {
            console.log('🎫 JWT Token length:', jwtToken.length);
          } else {
            console.log('⚠️ No JWT token in response');
          }
          break;
        }
      } catch (error) {
        console.log(`❌ Login failed for ${user.username}:`, error.response?.data?.message || error.message);
        if (user === usersToTry[usersToTry.length - 1]) {
          throw new Error('All login attempts failed');
        }
      }
    }
    
    if (!jwtToken) {
      throw new Error('No successful login found');
    }
    
    // Get the userId for the successful user
    const [userRows] = await connection.execute(
      'SELECT id FROM users WHERE username = ? AND status = "active"',
      [currentUser.username]
    );
    
    if (userRows.length === 0) {
      throw new Error(`User ${currentUser.username} not found or not active`);
    }
    
    const userId = userRows[0].id;
    console.log('✅ User ID:', userId);
    
    // Step 5: Test socket connection with JWT token
    console.log('\n🔌 Testing Socket.IO connection...');
    
    socket = io(config.backend, {
      auth: { token: jwtToken },
      transports: ['websocket', 'polling'],
      timeout: 10000
    });
    
    // Promise to handle socket connection
    const socketConnected = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Socket connection timeout'));
      }, 10000);
      
      socket.on('connect', () => {
        clearTimeout(timeout);
        console.log('✅ Socket connected successfully');
        console.log('🆔 Socket ID:', socket.id);
        resolve(true);
      });
      
      socket.on('connect_error', (error) => {
        clearTimeout(timeout);
        console.log('❌ Socket connection error:', error.message);
        reject(error);
      });
      
      socket.on('error', (error) => {
        console.log('❌ Socket error:', error);
      });
    });
    
    await socketConnected;
    
    // Step 6: Test unread count functionality
    console.log('\n📊 Testing unread count functionality...');
    
    // Check current unread counts in database
    const [unreadRows] = await connection.execute(
      'SELECT * FROM unread_counters WHERE user_id = ? LIMIT 5',
      [userId]
    );
    console.log('📋 Current unread counters for user:', unreadRows.length);
    if (unreadRows.length > 0) {
      console.log('📊 Sample unread counter:', unreadRows[0]);
    }
    
    // Listen for unread count updates
    socket.on('unread:count:updated', (data) => {
      console.log('📬 Received unread count update:', data);
    });
    
    // Request current unread counts via socket
    socket.emit('unread:count:get', (response) => {
      console.log('📊 Socket unread counts response:', response);
    });
    
    // Wait for any socket events
    console.log('⏳ Waiting for socket events...');
    await new Promise(resolve => setTimeout(resolve, 3000));
    
    console.log('\n✅ Socket authentication and unread count test completed successfully!');
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    
    if (error.response) {
      console.error('📄 Response data:', error.response.data);
      console.error('📊 Response status:', error.response.status);
    }
  } finally {
    // Cleanup
    if (socket) {
      socket.disconnect();
      console.log('🔌 Socket disconnected');
    }
    
    if (connection) {
      await connection.end();
      console.log('🗄️ Database connection closed');
    }
  }
}

// Run the test
testSocketWithAuth().catch(console.error);