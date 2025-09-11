// Complete authentication flow test

async function testCompleteAuth() {
  try {
    console.log("Testing complete authentication flow...");

    // Step 1: Get CSRF token
    console.log("\n1. Getting CSRF token...");
    const csrfResponse = await fetch("http://localhost:88/api/v1/csrf-token", {
      method: "GET",
    });

    const csrfData = await csrfResponse.json();
    console.log("CSRF response:", csrfData);

    const csrfToken = csrfData.token;
    const csrfCookies = csrfResponse.headers.get("set-cookie");
    console.log("CSRF cookies:", csrfCookies);

    if (!csrfToken) {
      console.error("Failed to get CSRF token");
      return;
    }

    // Step 2: Login with CSRF token and test credentials
    console.log("\n2. Attempting login with CSRF token...");
    const loginResponse = await fetch("http://localhost:88/api/v1/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfToken,
        ...(csrfCookies ? { Cookie: csrfCookies } : {}),
      },
      body: JSON.stringify({
        username: "superadmin",
        password: "admin123",
        captcha: "1234", // This might need to be calculated
        expectedCaptcha: "1234",
      }),
    });

    console.log("Login response status:", loginResponse.status);
    const loginData = await loginResponse.json();
    console.log("Login response data:", loginData);

    const loginCookies = loginResponse.headers.get("set-cookie");
    console.log("Login cookies:", loginCookies);

    if (loginData.success) {
      // Step 3: Test messages access with authentication cookies
      console.log("\n3. Testing messages access with auth cookies...");
      const allCookies = [csrfCookies, loginCookies].filter(Boolean).join("; ");

      const messagesResponse = await fetch(
        "http://localhost:3000/v3/next/messages",
        {
          method: "GET",
          headers: {
            Cookie: allCookies,
          },
          redirect: "manual",
        }
      );

      console.log("Messages response status:", messagesResponse.status);
      console.log(
        "Messages response headers:",
        Object.fromEntries(messagesResponse.headers)
      );

      if (messagesResponse.status >= 300 && messagesResponse.status < 400) {
        console.log(
          "REDIRECT DETECTED! Location:",
          messagesResponse.headers.get("location")
        );
      } else if (messagesResponse.status === 200) {
        console.log("SUCCESS! Messages page accessible!");
      }

      // Step 4: Test auth validation with cookies
      console.log("\n4. Testing auth validation with cookies...");
      const authResponse = await fetch(
        "http://localhost:88/api/v1/auth/session/validate",
        {
          method: "GET",
          headers: {
            Cookie: allCookies,
          },
        }
      );

      const authData = await authResponse.json();
      console.log("Auth validation result:", authData);
    } else {
      console.log("Login failed, cannot test messages access");
    }
  } catch (error) {
    console.error("Error during complete auth test:", error.message);
  }
}

testCompleteAuth();
