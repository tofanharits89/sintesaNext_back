/**
 * Test for Refresh Token Race Condition Fix
 * Verifies that concurrent refresh requests with the same token are properly handled
 */

import request from "supertest";
import { app } from "../../app";
import { User, Session } from "../../models";
import { generateTokens } from "../../utils/jwt";
import crypto from "crypto";

// Set longer timeout for async operations
jest.setTimeout(30000);

describe("Refresh Token Race Condition Fix", () => {
  let testUser: any;
  let sessionRecord: any;
  let refreshToken: string;
  let refreshTokenHash: string;

  beforeAll(async () => {
    // Create a test user
    testUser = await User.create({
      username: "race_test_user",
      password: "$2b$10$test.hash.for.password.testing.purposes.on.ly",
      name: "Race Test User",
      role: "user",
      status: "active",
      email: "race.test@example.com",
    });

    // Generate refresh token
    const { refreshToken: tokenData } = await generateTokens({
      id: testUser.id,
      username: testUser.username,
      role: testUser.role,
    });

    refreshToken = tokenData.token;
    refreshTokenHash = crypto.createHash("sha256").update(refreshToken).digest("hex");

    // Create session record
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
    sessionRecord = await Session.create({
      user_id: testUser.id,
      token_hash: crypto.createHash("sha256").update("dummy_access_token").digest("hex"),
      refresh_token_hash: refreshTokenHash,
      expires_at: expiresAt,
      is_active: true,
      last_activity: new Date(),
      user_agent: "Test Agent",
      ip_address: "127.0.0.1",
    });
  });

  afterAll(async () => {
    // Cleanup
    if (sessionRecord) {
      await sessionRecord.destroy();
    }
    if (testUser) {
      await testUser.destroy();
    }
  });

  test("should allow only ONE concurrent refresh request to succeed", async () => {
    // Simulate concurrent refresh requests
    const agent1 = request.agent(app);
    const agent2 = request.agent(app);
    const agent3 = request.agent(app);

    // Set the refresh token cookie for all agents
    agent1.set("Cookie", [`refresh_token=${refreshToken}`]);
    agent2.set("Cookie", [`refresh_token=${refreshToken}`]);
    agent3.set("Cookie", [`refresh_token=${refreshToken}`]);

    // Fire 3 concurrent refresh requests
    const [result1, result2, result3] = await Promise.allSettled([
      agent1.post("/api/v1/auth/refresh"),
      agent2.post("/api/v1/auth/refresh"),
      agent3.post("/api/v1/auth/refresh"),
    ]);

    // Count successful responses (status 200)
    let successCount = 0;

    if (result1.status === "fulfilled" && result1.value.status === 200) {
      successCount++;
    }
    if (result2.status === "fulfilled" && result2.value.status === 200) {
      successCount++;
    }
    if (result3.status === "fulfilled" && result3.value.status === 200) {
      successCount++;
    }

    // CRITICAL TEST: Only ONE request should succeed
    expect(successCount).toBe(1);

    console.log(
      `✓ Race condition test passed: ${successCount}/3 concurrent requests succeeded (expected: 1)`,
    );
  });

  test("should reject second refresh attempt with same token", async () => {
    const agent = request.agent(app);

    // First refresh should succeed
    const firstResponse = await agent.post("/api/v1/auth/refresh");
    expect(firstResponse.status).toBe(200);
    console.log("✓ First refresh request succeeded");

    // Second refresh with same cookie should fail
    const secondResponse = await agent.post("/api/v1/auth/refresh");
    expect(secondResponse.status).toBe(401);
    expect(secondResponse.body.error).toMatch(/already used|invalid|expired/);
    console.log("✓ Second refresh request correctly rejected");
  });

  test("should reject refresh with tampered token", async () => {
    const agent = request.agent(app);

    // Set a tampered refresh token
    const tamperedToken = refreshToken + "tampered";
    agent.set("Cookie", [`refresh_token=${tamperedToken}`]);

    const response = await agent.post("/api/v1/auth/refresh");

    // Should be rejected due to invalid JWT signature
    expect(response.status).toBe(401);
    console.log("✓ Tampered token correctly rejected");
  });
});
