// Test script to verify the messages page access after fixing the auth endpoint
const BASE_URL = 'http://localhost:3000';
const BACKEND_URL = 'http://localhost:88/api/v1';
const BASE_PATH = '/v3/next';

async function testMessagesPageAccess() {
  console.log('🧪 Testing messages page access after auth endpoint fix...');
  
  try {
    // Step 1: Get CSRF token
    console.log('\n1. Getting CSRF token...');
    const csrfResponse = await fetch(`${BASE_URL}${BASE_PATH}/api/csrf-token`);
    const csrfData = await csrfResponse.json().catch(() => ({}));
    console.log(`CSRF Status: ${csrfResponse.status}, Token: ${csrfData.csrfToken ? 'received' : 'undefined'}`);
    
    // Step 2: Login
    console.log('\n2. Logging in...');
    const loginResponse = await fetch(`${BASE_URL}${BASE_PATH}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfData.csrfToken || ''
      },
      body: JSON.stringify({
        username: 'admin',
        password: 'admin123'
      })
    });
    
    const loginData = await loginResponse.json().catch(() => ({}));
    const cookies = loginResponse.headers.get('set-cookie') || '';
    console.log(`Login Status: ${loginResponse.status}, Success: ${loginData.success}, Cookies: ${cookies ? 'set' : 'none'}`);
    
    if (!loginData.success) {
      console.log('❌ Login failed, cannot test messages page');
      return;
    }
    
    // Step 3: Test backend session validation endpoint directly
    console.log('\n3. Testing backend session validation...');
    const sessionResponse = await fetch(`${BACKEND_URL}/session/validate`, {
      headers: { cookie: cookies }
    });
    const sessionData = await sessionResponse.json().catch(() => ({}));
    console.log(`Backend Session Status: ${sessionResponse.status}, Valid: ${sessionData.success}`);
    
    // Step 4: Test messages page access
    console.log('\n4. Testing messages page access...');
    const messagesResponse = await fetch(`${BASE_URL}${BASE_PATH}/messages`, {
      headers: { cookie: cookies },
      redirect: 'manual'
    });
    
    console.log(`Messages Page Status: ${messagesResponse.status}`);
    
    if (messagesResponse.status === 307 || messagesResponse.status === 302) {
      const location = messagesResponse.headers.get('location');
      console.log(`Redirected to: ${location}`);
      
      if (location && location.includes('/login')) {
        console.log('❌ Still redirecting to login - auth issue persists');
      } else {
        console.log('✅ Redirecting to non-login page - might be working');
      }
    } else if (messagesResponse.status === 200) {
      console.log('✅ Messages page loaded successfully!');
    } else {
      console.log(`❌ Unexpected status: ${messagesResponse.status}`);
    }
    
    // Step 5: Test dashboard for comparison
    console.log('\n5. Testing dashboard access for comparison...');
    const dashboardResponse = await fetch(`${BASE_URL}${BASE_PATH}/dashboard`, {
      headers: { cookie: cookies },
      redirect: 'manual'
    });
    console.log(`Dashboard Status: ${dashboardResponse.status}`);
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
  }
}

testMessagesPageAccess();