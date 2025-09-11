// Using built-in fetch API in Node.js 20+

async function testLoginFlow() {
  try {
    console.log('Testing complete login flow...');
    
    // Step 1: Try to login with test credentials
    console.log('\n1. Attempting login...');
    const loginResponse = await fetch('http://localhost:88/api/v1/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: 'test@example.com',
        password: 'password123'
      })
    });
    
    console.log('Login response status:', loginResponse.status);
    const loginData = await loginResponse.json();
    console.log('Login response data:', loginData);
    
    // Extract cookies from login response
    const setCookieHeaders = loginResponse.headers.get('set-cookie');
    console.log('Set-Cookie headers:', setCookieHeaders);
    
    if (setCookieHeaders) {
      // Step 2: Use the cookies to access messages page
      console.log('\n2. Testing messages access with cookies...');
      const messagesResponse = await fetch('http://localhost:3000/v3/next/messages', {
        method: 'GET',
        headers: {
          'Cookie': setCookieHeaders
        },
        redirect: 'manual'
      });
      
      console.log('Messages with cookies status:', messagesResponse.status);
      console.log('Messages with cookies headers:', Object.fromEntries(messagesResponse.headers));
      
      if (messagesResponse.status >= 300 && messagesResponse.status < 400) {
        console.log('REDIRECT with cookies! Location:', messagesResponse.headers.get('location'));
      }
      
      // Step 3: Test auth validation with cookies
      console.log('\n3. Testing auth validation with cookies...');
      const authResponse = await fetch('http://localhost:88/api/v1/auth/session/validate', {
        method: 'GET',
        headers: {
          'Cookie': setCookieHeaders
        }
      });
      
      const authData = await authResponse.json();
      console.log('Auth validation with cookies:', authData);
    }
    
  } catch (error) {
    console.error('Error during login flow test:', error.message);
  }
}

testLoginFlow();