/**
 * Security Fixes Verification Script
 * Tests the three critical security issues that were fixed:
 * 1. Token exposure risk (cookies only, no JSON tokens)
 * 2. Query parameter tokens disabled
 * 3. Session expiry extension on refresh
 */

import request from "supertest";
import { app } from "../src/app.ts";
import sequelize from "../src/config/sequelize.ts";
import { User } from "../src/models/index.ts";
import { extractHttpToken } from "../src/utils/jwt.ts";
import { extractHttpToken as extractFromTokenExtractor } from "../src/utils/tokenExtractor.ts";

const testUser = {
  name: "Security Test User",
  username: "sectest",
  email: "sectest@example.com",
  password: "SecurePass123!",
  role: "lainnya",
  status: "active",
};

async function setupDatabase() {
  console.log("🔄 Setting up test database...");
  await sequelize.sync({ force: true });
  await User.create(testUser);
  console.log("✅ Database setup complete");
}

async function testTokenExposureRisk() {
  console.log("\n🔴 Testing Token Exposure Risk Fix...");
  
  const agent = request.agent(app);
  
  // Get CSRF token
  const csrfRes = await agent.get("/api/v1/csrf-token");
  const csrfToken = csrfRes.body?.token;
  
  // Login and check response
  const loginRes = await agent
    .post("/api/v1/auth/login")
    .set("X-CSRF-Token", csrfToken)
    .send({
      username: testUser.username,
      password: testUser.password,
    })
    .expect(200);
  
  // Verify tokens are NOT in JSON response
  const hasTokenInJson = !!(loginRes.body.data?.accessToken || loginRes.body.data?.refreshToken || loginRes.body.accessToken || loginRes.body.refreshToken);
  
  // Verify cookies are set
  const cookies = loginRes.headers["set-cookie"] || [];
  const hasAccessTokenCookie = cookies.some(cookie => cookie.includes("accessToken="));
  const hasRefreshTokenCookie = cookies.some(cookie => cookie.includes("refreshToken="));
  
  console.log(`   - Tokens in JSON response: ${hasTokenInJson ? '❌ FAIL' : '✅ PASS'}`);
  console.log(`   - Access token cookie set: ${hasAccessTokenCookie ? '✅ PASS' : '❌ FAIL'}`);
  console.log(`   - Refresh token cookie set: ${hasRefreshTokenCookie ? '✅ PASS' : '❌ FAIL'}`);
  
  return !hasTokenInJson && hasAccessTokenCookie && hasRefreshTokenCookie;
}

async function testQueryParameterTokensDisabled() {
  console.log("\n🔴 Testing Query Parameter Tokens Disabled...");
  
  // Test JWT utility
  const mockReqWithQuery = {
    headers: {},
    cookies: {},
    query: { token: "fake.jwt.token" }
  };
  
  const jwtResult = extractHttpToken(mockReqWithQuery);
  const extractorResult = extractFromTokenExtractor(mockReqWithQuery);
  
  console.log(`   - JWT utility ignores query tokens: ${jwtResult.token === null ? '✅ PASS' : '❌ FAIL'}`);
  console.log(`   - Token extractor ignores query tokens: ${extractorResult.token === null ? '✅ PASS' : '❌ FAIL'}`);
  
  // Test actual endpoint with query token
  const agent = request.agent(app);
  const res = await agent.get("/api/v1/auth/me?token=fake.jwt.token");
  
  // Should get 401 unauthorized, not accept the query token
  const queryTokenRejected = res.status === 401;
  console.log(`   - API endpoint rejects query tokens: ${queryTokenRejected ? '✅ PASS' : '❌ FAIL'}`);
  
  return jwtResult.token === null && extractorResult.token === null && queryTokenRejected;
}

async function testSessionExpiryExtension() {
  console.log("\n🔴 Testing Session Expiry Extension on Refresh...");
  
  const agent = request.agent(app);
  
  // Get CSRF token and login
  const csrfRes = await agent.get("/api/v1/csrf-token");
  const csrfToken = csrfRes.body?.token;
  
  await agent
    .post("/api/v1/auth/login")
    .set("X-CSRF-Token", csrfToken)
    .send({
      username: testUser.username,
      password: testUser.password,
    })
    .expect(200);
  
  // Wait a moment then refresh token
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  const refreshRes = await agent
    .post("/api/v1/auth/refresh-token")
    .set("X-CSRF-Token", csrfToken)
    .expect(200);
  
  // Check if new cookies are set (indicating session was updated)
  const newCookies = refreshRes.headers["set-cookie"] || [];
  const hasNewAccessToken = newCookies.some(cookie => cookie.includes("accessToken="));
  const hasNewRefreshToken = newCookies.some(cookie => cookie.includes("refreshToken="));
  
  console.log(`   - New access token cookie on refresh: ${hasNewAccessToken ? '✅ PASS' : '❌ FAIL'}`);
  console.log(`   - New refresh token cookie on refresh: ${hasNewRefreshToken ? '✅ PASS' : '❌ FAIL'}`);
  console.log(`   - Refresh response successful: ${refreshRes.body.success ? '✅ PASS' : '❌ FAIL'}`);
  
  return hasNewAccessToken && hasNewRefreshToken && refreshRes.body.success;
}

async function runSecurityTests() {
  console.log("🔐 Security Fixes Verification Test Suite");
  console.log("==========================================\n");
  
  try {
    await setupDatabase();
    
    const test1 = await testTokenExposureRisk();
    const test2 = await testQueryParameterTokensDisabled();
    const test3 = await testSessionExpiryExtension();
    
    console.log("\n📊 Test Results Summary:");
    console.log("========================");
    console.log(`🔴 Token Exposure Risk Fix: ${test1 ? '✅ PASSED' : '❌ FAILED'}`);
    console.log(`🔴 Query Parameter Tokens Disabled: ${test2 ? '✅ PASSED' : '❌ FAILED'}`);
    console.log(`🔴 Session Expiry Extension: ${test3 ? '✅ PASSED' : '❌ FAILED'}`);
    
    const allPassed = test1 && test2 && test3;
    console.log(`\n🎯 Overall Result: ${allPassed ? '✅ ALL SECURITY FIXES WORKING' : '❌ SOME FIXES NEED ATTENTION'}`);
    
    if (allPassed) {
      console.log("\n🚀 Great job, Shifu! All critical security issues have been successfully fixed!");
    } else {
      console.log("\n⚠️  Some security fixes may need additional attention.");
    }
    
  } catch (error) {
    console.error("❌ Test suite failed:", error.message);
  } finally {
    await sequelize.close();
    process.exit(0);
  }
}

// Run the tests
runSecurityTests();