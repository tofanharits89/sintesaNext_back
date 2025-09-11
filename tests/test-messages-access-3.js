// Using built-in fetch API (Node.js 18+)

const BACKEND_URL = 'http://localhost:88/api/v1';
const FRONTEND_URL = 'http://localhost:3000';

console.log('=== Messages Page Access Test ===\n');

async function testMessagesAccess() {
  try {
    // 1. Get CSRF token
    console.log('1. Getting CSRF token...');
    const csrfResponse = await fetch(`${BACKEND_URL}/csrf-token`);
    const csrfData = await csrfResponse.json();
    const csrfToken = csrfData.token;
    const csrfCookies = csrfResponse.headers.get('set-cookie')?.split(', ').join('; ');
    console.log('CSRF Token:', csrfToken);

    // 2. Login with test credentials
    console.log('\n2. Logging in with CSRF token...');
    const loginResponse = await fetch(`${BACKEND_URL}/auth/login`, {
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
    console.log('Login success:', loginData.success);
    
    const loginCookies = loginResponse.headers.get('set-cookie');
    
    // Parse cookies
    const cookies = {};
    if (loginCookies) {
      loginCookies.split(', ').forEach(cookie => {
        const [nameValue] = cookie.split(';');
        const [name, value] = nameValue.split('=');
        if (name && value) {
          cookies[name.trim()] = value.trim();
        }
      });
    }
    console.log('Cookies received:', Object.keys(cookies));

    // 3. Test direct access to messages page
    console.log('\n3. Testing direct access to /messages page...');
    const cookieHeader = Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join('; ');
    
    const messagesResponse = await fetch(`${FRONTEND_URL}/messages`, {
      method: 'GET',
      headers: {
        'Cookie': cookieHeader,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      redirect: 'manual' // Don't follow redirects automatically
    });

    console.log('Messages page status:', messagesResponse.status);
    
    if (messagesResponse.status >= 300 && messagesResponse.status < 400) {
      console.log('REDIRECT DETECTED to:', messagesResponse.headers.get('location'));
    } else if (messagesResponse.status === 200) {
      console.log('SUCCESS: Messages page loaded successfully!');
    } else {
      console.log('ERROR: Unexpected status code');
    }

    // 4. Test the middleware auth validation endpoint directly
    console.log('\n4. Testing backend auth validation...');
    const authValidationResponse = await fetch(`${BACKEND_URL}/auth/session/validate`, {
      method: 'GET',
      headers: {
        'Cookie': cookieHeader
      }
    });

    console.log('Backend auth validation status:', authValidationResponse.status);
    const authValidationData = await authValidationResponse.json();
    console.log('Backend auth validation success:', authValidationData.success);

    // 5. Test with Next.js API route for session validation
    console.log('\n5. Testing Next.js session validation API...');
    try {
      const nextAuthResponse = await fetch(`${FRONTEND_URL}/api/auth/session/validate`, {
        method: 'GET',
        headers: {
          'Cookie': cookieHeader
        }
      });

      console.log('Next.js auth validation status:', nextAuthResponse.status);
      if (nextAuthResponse.status === 200) {
        const nextAuthData = await nextAuthResponse.json();
        console.log('Next.js auth validation success:', nextAuthData.success);
      } else {
        console.log('Next.js auth validation failed with status:', nextAuthResponse.status);
      }
    } catch (error) {
      console.log('Next.js auth validation error:', error.message);
    }

  } catch (error) {
    console.error('Test failed:', error.message);
  }
}

testMessagesAccess();