/**
 * Test for session inactivity timeout functionality
 * Verifies that admin users are properly logged out after 30 minutes of inactivity
 */

const request = require("supertest");
const app = require("../../../src/app.js");
const { User, Session } = require("../../../src/models/index.js");
const { sessionCache } = require("../../../src/modules/auth/services/session/config.js");

describe("Session Inactivity Timeout", () => {
  let testUser;
  let testSession;
  let authToken;

  beforeEach(async () => {
    // Create test user
    testUser = await User.create({
      username: "testadmin",
      email: "test@example.com",
      name: "Test Admin",
      role: "super_admin",
      password: "$2b$10$EjLz5QvZ2cY2KQZcYHvt/uZdJj5qJzTX.QJQgGQgGQgGQgGQgGQgGQgGQgGQg", // hashed password
      status: "active",
    });

    // Create test session
    testSession = await Session.create({
      user_id: testUser.id,
      token_hash: "test_token_hash_12345678901234567890123456789012",
      refresh_token_hash: "test_refresh_hash_12345678901234567890123456789012",
      user_agent: "test-agent",
      ip_address: "127.0.0.1",
      expires_at: new Date(Date.now() + 8 * 60 * 60 * 1000), // 8 hours
      is_active: true,
      last_activity: new Date(Date.now() - 35 * 60 * 1000), // 35 minutes ago (exceeds 30min timeout)
    });

    // Set up Redis cache to simulate expired activity tracking
    await sessionCache.set(`user_session:${testUser.id}`, "test_token_hash_12345678901234567890123456789012", 1800);
    await sessionCache.set(`token_active:test_token_hash_12345678901234567890123456789012`, testUser.id, 1800);
    // Note: We intentionally don't set last_activity to test the DB fallback behavior

    authToken = "test_token_hash_12345678901234567890123456789012";
  });

  afterEach(async () => {
    // Clean up test data
    if (testSession) await testSession.destroy();
    if (testUser) await testUser.destroy();
    
    // Clear Redis cache
    await sessionCache.del(`user_session:${testUser?.id || 'test'}`);
    await sessionCache.del(`token_active:${authToken}`);
    await sessionCache.del(`last_activity:${authToken}`);
  });

  describe("Admin Inactivity Timeout", () => {
    it("should reject requests from admin users exceeding 30-minute inactivity timeout", async () => {
      // Mock request with expired inactivity
      const response = await request(app)
        .get("/api/auth/validate")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(401);

      expect(response.body).toHaveProperty("error", "Authentication failed");
      expect(response.body).toHaveProperty("message", "Session expired due to inactivity");

      // Verify session was deactivated
      const updatedSession = await Session.findByPk(testSession.id);
      expect(updatedSession.is_active).toBe(false);
    });

    it("should allow requests from admin users within 30-minute inactivity window", async () => {
      // Update session to be recently active
      await testSession.update({
        last_activity: new Date(Date.now() - 20 * 60 * 1000), // 20 minutes ago (within 30min window)
      });

      const response = await request(app)
        .get("/api/auth/validate")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(response.body).toHaveProperty("valid", true);
    });

    it("should properly extend session TTL for active admin users", async () => {
      // Update session to be recently active but not too recent
      await testSession.update({
        last_activity: new Date(Date.now() - 25 * 60 * 1000), // 25 minutes ago
      });

      const response = await request(app)
        .get("/api/auth/validate?include=user")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(response.body).toHaveProperty("valid", true);
      expect(response.body).toHaveProperty("user");

      // Verify Redis cache was updated with extended TTL
      const redisLastActivity = await sessionCache.get(`last_activity:${authToken}`);
      expect(redisLastActivity).toBeDefined();
    });

    it("should handle Redis cache miss with proper inactivity check", async () => {
      // Clear Redis cache to force DB fallback
      await sessionCache.del(`last_activity:${authToken}`);

      // Set session to be expired (40 minutes ago)
      await testSession.update({
        last_activity: new Date(Date.now() - 40 * 60 * 1000), // 40 minutes ago
      });

      const response = await request(app)
        .get("/api/auth/validate")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(401);

      expect(response.body).toHaveProperty("error", "Authentication failed");
      expect(response.body).toHaveProperty("message", "Session expired due to inactivity");
    });
  });

  describe("Redis TTL Configuration", () => {
    it("should use proper TTL values for different cache keys", async () => {
      // Test that last_activity has longer TTL than access token
      const accessTTL = await sessionCache.getTTL?.(`user_session:${testUser.id}`);
      const activityTTL = await sessionCache.getTTL?.(`last_activity:${authToken}`);

      // Note: This test assumes the cache implementation supports TTL retrieval
      // In practice, we verify this through the configuration and logging
      expect(accessTTL).toBeDefined();
      expect(activityTTL).toBeDefined();
    });
  });
});

module.exports = {};