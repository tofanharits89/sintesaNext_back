// Test script to debug cookie parsing in session validation

async function testCookieDebug() {
  console.log('=== Cookie Debug Test ===\n');

  try {
    // Step 1: Get CSRF token
    console.log('1. Getting CSRF token...');
    const csrfResponse = await fetch('http://localhost:88/api/v1/csrf-token');
    const csrfData = await csrfResponse.json();
    const csrfToken = csrfData.token;
    console.log('CSRF Token:', csrfToken);
    
    // Extract cookies from CSRF response
    const csrfCookies = csrfResponse.headers.get('set-cookie') || '';
    console.log('CSRF Cookies:', csrfCookies);

    // Step 2: Login with CSRF token
    console.log('\n2. Logging in with CSRF token...');
    const loginResponse = await fetch('http://localhost:88/api/v1/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken,
        'Cookie': csrfCookies
      },
      body: JSON.stringify({
        username: 'superadmin',
        password: 'admin123',
        captcha: '1234',
        expectedCaptcha: '1234'
      })
    });

    console.log('Login status:', loginResponse.status);
    const loginData = await loginResponse.json();
    console.log('Login response:', loginData);
    
    // Extract all cookies from login response
    const loginCookies = loginResponse.headers.get('set-cookie') || '';
    console.log('Login Set-Cookie header:', loginCookies);
    
    // Parse cookies manually
    const cookieMap = {};
    if (loginCookies) {
      loginCookies.split(',').forEach(cookie => {
        const parts = cookie.trim().split(';')[0].split('=');
        if (parts.length === 2) {
          cookieMap[parts[0].trim()] = parts[1].trim();
        }
      });
    }
    console.log('Parsed cookies:', cookieMap);

    // Step 3: Test session validation with cookies
    console.log('\n3. Testing session validation with cookies...');
    const cookieHeader = Object.entries(cookieMap)
      .map(([key, value]) => `${key}=${value}`)
      .join('; ');
    console.log('Cookie header to send:', cookieHeader);
    
    const validateResponse = await fetch('http://localhost:88/api/v1/auth/session/validate', {
      method: 'GET',
      headers: {
        'Cookie': cookieHeader
      }
    });
    
    console.log('Validation status:', validateResponse.status);
    const validateData = await validateResponse.json();
    console.log('Validation response:', validateData);
    
    // Step 4: Test with Authorization header instead
    console.log('\n4. Testing with Authorization header...');
    if (cookieMap.accessToken) {
      const authResponse = await fetch('http://localhost:88/api/v1/auth/session/validate', {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${cookieMap.accessToken}`
        }
      });
      
      console.log('Auth header status:', authResponse.status);
      const authData = await authResponse.json();
      console.log('Auth header response:', authData);
    }
    
  } catch (error) {
    console.error('Test error:', error.message);
  }
}

testCookieDebug();