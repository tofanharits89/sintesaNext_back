// Test direct access to messages page with correct basePath
// Using built-in fetch (Node.js 18+)

async function testDirectMessagesAccess() {
  console.log('=== Direct Messages Page Test with BasePath ===\n');

  try {
    // Step 1: Get CSRF token with correct basePath
    console.log('1. Getting CSRF token with basePath...');
    const csrfResp = await fetch('http://localhost:3000/v3/next/api/csrf-token');
    const csrfData = await csrfResp.json();
    const csrfToken = csrfData.csrfToken;
    console.log('CSRF Token:', csrfToken);

    // Step 2: Login with correct basePath
    console.log('\n2. Logging in with basePath...');
    const loginResp = await fetch('http://localhost:3000/v3/next/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken
      },
      body: JSON.stringify({
        username: 'superadmin',
        password: 'admin123',
        expectedCaptcha: csrfToken
      })
    });

    const loginData = await loginResp.json();
    console.log('Login status:', loginResp.status);
    console.log('Login success:', loginData.success);

    if (!loginData.success) {
      console.log('Login failed, cannot test messages page');
      return;
    }

    // Extract cookies properly
    const setCookieHeaders = loginResp.headers.get('set-cookie') || '';
    console.log('Raw cookies:', setCookieHeaders);
    
    // Step 3: Test backend auth validation first
    console.log('\n3. Testing backend auth validation...');
    const authResp = await fetch('http://localhost:88/api/v1/auth/verify-fast', {
      headers: {
        'Cookie': setCookieHeaders
      }
    });
    
    console.log('Backend auth status:', authResp.status);
    if (authResp.status === 200) {
      const authData = await authResp.json();
      console.log('Backend auth success:', authData.success);
      console.log('User ID:', authData.data?.userId);
    } else {
      console.log('Backend auth failed - this explains the redirect!');
      const errorData = await authResp.text();
      console.log('Backend auth error:', errorData.substring(0, 200));
    }

    // Step 4: Test messages page with correct basePath
    console.log('\n4. Testing messages page with basePath...');
    
    const messagesResp = await fetch('http://localhost:3000/v3/next/messages', {
      headers: {
        'Cookie': setCookieHeaders
      },
      redirect: 'manual' // Don't follow redirects
    });
    
    console.log('Messages page status:', messagesResp.status);
    
    if (messagesResp.status === 302 || messagesResp.status === 301 || messagesResp.status === 307) {
      const redirectLocation = messagesResp.headers.get('location');
      console.log('REDIRECT detected to:', redirectLocation);
      console.log('This confirms: Messages page redirects to login = Authentication failed');
      
      // Check if it's a relative URL and make it absolute
      const fullRedirectUrl = redirectLocation.startsWith('http') 
        ? redirectLocation 
        : `http://localhost:3000${redirectLocation}`;
      
      console.log('\n5. Following redirect to see login page...');
      const redirectResp = await fetch(fullRedirectUrl, {
        redirect: 'manual'
      });
      
      console.log('Login page status:', redirectResp.status);
      if (redirectResp.status === 200) {
        console.log('Successfully redirected to login page');
      }
      
    } else if (messagesResp.status === 404) {
      console.log('404 - Page not found');
    } else if (messagesResp.status === 200) {
      console.log('SUCCESS - Messages page loaded!');
      const body = await messagesResp.text();
      console.log('Page contains "Messages":', body.includes('Messages'));
      console.log('Page contains "MessagesPage":', body.includes('MessagesPage'));
    }

    // Step 6: Test dashboard access for comparison
    console.log('\n6. Testing dashboard access for comparison...');
    const dashboardResp = await fetch('http://localhost:3000/v3/next/dashboard', {
      headers: {
        'Cookie': setCookieHeaders
      },
      redirect: 'manual'
    });
    
    console.log('Dashboard status:', dashboardResp.status);
    if (dashboardResp.status === 200) {
      console.log('Dashboard loads successfully');
    } else if (dashboardResp.status === 302 || dashboardResp.status === 301 || dashboardResp.status === 307) {
      console.log('Dashboard also redirects to:', dashboardResp.headers.get('location'));
      console.log('This means the authentication issue affects all protected pages');
    }

  } catch (error) {
    console.error('Test failed:', error.message);
  }
}

testDirectMessagesAccess();