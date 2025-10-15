/**
 * Test script for session enforcement
 * Tests both default (kick-previous) and strict (block-concurrent) modes
 */

const axios = require('axios');

const BASE_URL = process.env.BASE_URL || 'http://localhost:88';
const API_URL = `${BASE_URL}/api/v1`;

// Test credentials (adjust as needed)
const TEST_USER = {
  username: process.env.TEST_USERNAME || 'testuser',
  password: process.env.TEST_PASSWORD || 'testpass123',
};

async function login(username, password) {
  try {
    const response = await axios.post(
      `${API_URL}/auth/login`,
      { username, password },
      { withCredentials: true }
    );
    
    const cookies = response.headers['set-cookie'];
    const accessToken = cookies?.find(c => c.startsWith('access_token='));
    const refreshToken = cookies?.find(c => c.startsWith('refresh_token='));
    
    return {
      success: true,
      user: response.data.data.user,
      cookies: cookies,
      accessToken: accessToken?.split(';')[0].split('=')[1],
      refreshToken: refreshToken?.split(';')[0].split('=')[1],
    };
  } catch (error) {
    return {
      success: false,
      error: error.response?.data?.message || error.message,
      status: error.response?.status,
    };
  }
}

async function validateSession(cookies) {
  try {
    const response = await axios.get(
      `${API_URL}/auth/validate`,
      {
        headers: { Cookie: cookies.join('; ') },
        withCredentials: true,
      }
    );
    return { valid: true, data: response.data };
  } catch (error) {
    return {
      valid: false,
      error: error.response?.data?.message || error.message,
      status: error.response?.status,
    };
  }
}

async function testDefaultMode() {
  console.log('\n=== Test 1: Default Mode (Kick Previous Session) ===\n');
  
  // Login from device 1
  console.log('1. Login from Device 1...');
  const device1 = await login(TEST_USER.username, TEST_USER.password);
  if (!device1.success) {
    console.error('❌ Device 1 login failed:', device1.error);
    return;
  }
  console.log('✅ Device 1 logged in:', device1.user.username);
  
  // Validate device 1 session
  console.log('\n2. Validate Device 1 session...');
  const device1Valid1 = await validateSession(device1.cookies);
  console.log(device1Valid1.valid ? '✅ Device 1 session valid' : '❌ Device 1 session invalid');
  
  // Login from device 2 (should succeed and kick device 1)
  console.log('\n3. Login from Device 2 (should kick Device 1)...');
  const device2 = await login(TEST_USER.username, TEST_USER.password);
  if (!device2.success) {
    console.error('❌ Device 2 login failed:', device2.error);
    return;
  }
  console.log('✅ Device 2 logged in:', device2.user.username);
  
  // Wait a moment for cache propagation
  await new Promise(resolve => setTimeout(resolve, 500));
  
  // Validate device 2 session (should be valid)
  console.log('\n4. Validate Device 2 session...');
  const device2Valid = await validateSession(device2.cookies);
  console.log(device2Valid.valid ? '✅ Device 2 session valid' : '❌ Device 2 session invalid');
  
  // Validate device 1 session (should be invalid now)
  console.log('\n5. Validate Device 1 session (should be kicked)...');
  const device1Valid2 = await validateSession(device1.cookies);
  console.log(device1Valid2.valid ? '❌ Device 1 still valid (unexpected!)' : '✅ Device 1 kicked as expected');
  
  console.log('\n✅ Default mode test complete\n');
}

async function testStrictMode() {
  console.log('\n=== Test 2: Strict Mode (Block Concurrent Login) ===\n');
  console.log('⚠️  Set AUTH_BLOCK_CONCURRENT_LOGIN=1 in .env to test this mode\n');
  
  // Login from device 1
  console.log('1. Login from Device 1...');
  const device1 = await login(TEST_USER.username, TEST_USER.password);
  if (!device1.success) {
    console.error('❌ Device 1 login failed:', device1.error);
    return;
  }
  console.log('✅ Device 1 logged in:', device1.user.username);
  
  // Try to login from device 2 (should be blocked if strict mode enabled)
  console.log('\n2. Try to login from Device 2 (should be blocked in strict mode)...');
  const device2 = await login(TEST_USER.username, TEST_USER.password);
  
  if (!device2.success && device2.error.includes('already active')) {
    console.log('✅ Device 2 blocked as expected (strict mode active)');
  } else if (device2.success) {
    console.log('⚠️  Device 2 login succeeded (strict mode not enabled or default mode active)');
  } else {
    console.error('❌ Unexpected error:', device2.error);
  }
  
  console.log('\n✅ Strict mode test complete\n');
}

async function main() {
  console.log('Session Enforcement Test Suite');
  console.log('==============================');
  console.log(`Base URL: ${BASE_URL}`);
  console.log(`Test User: ${TEST_USER.username}`);
  
  try {
    await testDefaultMode();
    await testStrictMode();
    
    console.log('\n✅ All tests complete!');
    console.log('\nConfiguration:');
    console.log('- AUTH_SINGLE_SESSION=1 (required for enforcement)');
    console.log('- AUTH_BLOCK_CONCURRENT_LOGIN=0 (default: kick previous)');
    console.log('- AUTH_BLOCK_CONCURRENT_LOGIN=1 (strict: block second login)');
    console.log('- AUTH_DB_CLEANUP_ON_MISMATCH=1 (recommended: cleanup stale DB rows)');
  } catch (error) {
    console.error('\n❌ Test failed:', error.message);
    process.exit(1);
  }
}

main();
