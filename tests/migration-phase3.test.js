/**
 * Migration Phase 3 Tests
 * 
 * Tests to ensure TypeScript migration of services doesn't break existing functionality.
 * These tests verify the behavior before and after migration.
 */

import { SessionService } from "../src/services/sessionService.js";
import { LoginHistoryService } from "../src/services/loginHistoryService.js";
import { User, Session, UserLoginHistory } from "../src/models/index.js";
import { generateAccessToken, generateRefreshToken } from "../src/utils/jwt.js";
import crypto from "crypto";

describe("Migration Phase 3 - Services", () => {
  let testUser;
  let testSession;
  let validToken;
  let validRefreshToken;

  beforeAll(async () => {
    // Create test user
    testUser = await User.create({
      name: "Test User",
      username: "testuser_services",
      email: "testuser_services@example.com",
      password: "password123",
      role: "lainnya",
    });

    // Generate tokens
    const tokenPayload = {
      id: testUser.id,
      userId: testUser.id,
      username: testUser.username,
      role: testUser.role,
    };

    const accessTokenResult = await generateAccessToken(tokenPayload);
    const refreshTokenResult = await generateRefreshToken(tokenPayload);
    
    validToken = accessTokenResult.token;
    validRefreshToken = refreshTokenResult.token;

    // Create test session
    testSession = await Session.create({
      user_id: testUser.id,
      token_hash: crypto.createHash("sha256").update(validToken).digest("hex"),
      refresh_token_hash: crypto.createHash("sha256").update(validRefreshToken).digest("hex"),
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
      user_agent: "Test Browser",
      ip_address: "127.0.0.1",
    });
  });

  afterAll(async () => {
    // Clean up
    await UserLoginHistory.destroy({ where: { user_id: testUser.id }, force: true });
    await Session.destroy({ where: { user_id: testUser.id }, force: true });
    await User.destroy({ where: { id: testUser.id }, force: true });
  });

  describe("SessionService", () => {
    describe("Class Structure", () => {
      test("should be a class with static methods", () => {
        expect(typeof SessionService).toBe("function");
        expect(typeof SessionService.getSessionByToken).toBe("function");
        expect(typeof SessionService.getSessionByRefreshToken).toBe("function");
        expect(typeof SessionService.updateSession).toBe("function");
        expect(typeof SessionService.deactivateSession).toBe("function");
        expect(typeof SessionService.cleanupExpiredSessions).toBe("function");
      });

      test("should have cache management methods", () => {
        expect(typeof SessionService.invalidateSessionCache).toBe("function");
        expect(typeof SessionService.clearCache).toBe("function");
        expect(typeof SessionService.getSessionStats).toBe("function");
      });

      test("should have socket management methods", () => {
        expect(typeof SessionService.disconnectUserSockets).toBe("function");
        expect(typeof SessionService.trackSocketConnection).toBe("function");
        expect(typeof SessionService.trackSocketDisconnection).toBe("function");
        expect(typeof SessionService.getActiveSocketSessions).toBe("function");
      });
    });

    describe("getSessionByToken", () => {
      test("should retrieve session by valid token", async () => {
        const session = await SessionService.getSessionByToken(validToken);
        
        expect(session).toBeTruthy();
        expect(session.id).toBe(testSession.id);
        expect(session.user_id).toBe(testUser.id);
        expect(session.user).toBeTruthy();
        expect(session.user.id).toBe(testUser.id);
        expect(session.user.username).toBe(testUser.username);
      });

      test("should return null for invalid token", async () => {
        const session = await SessionService.getSessionByToken("invalid-token");
        expect(session).toBeNull();
      });

      test("should return null for expired session", async () => {
        // Create expired session
        const expiredSession = await Session.create({
          user_id: testUser.id,
          token_hash: crypto.createHash("sha256").update("expired-token").digest("hex"),
          expires_at: new Date(Date.now() - 24 * 60 * 60 * 1000), // Yesterday
          user_agent: "Test Browser",
          ip_address: "127.0.0.1",
        });

        const session = await SessionService.getSessionByToken("expired-token");
        expect(session).toBeNull();

        // Clean up
        await expiredSession.destroy();
      });

      test("should use caching for repeated requests", async () => {
        // Clear cache first
        SessionService.clearCache();

        // First call should hit database
        const session1 = await SessionService.getSessionByToken(validToken);
        expect(session1).toBeTruthy();

        // Second call should hit cache (we can't directly test this without mocking, 
        // but we can verify it returns the same result)
        const session2 = await SessionService.getSessionByToken(validToken);
        expect(session2).toBeTruthy();
        expect(session2.id).toBe(session1.id);
      });
    });

    describe("getSessionByRefreshToken", () => {
      test("should retrieve session by valid refresh token", async () => {
        const session = await SessionService.getSessionByRefreshToken(validRefreshToken);
        
        expect(session).toBeTruthy();
        expect(session.id).toBe(testSession.id);
        expect(session.user_id).toBe(testUser.id);
        expect(session.user).toBeTruthy();
        expect(session.user.id).toBe(testUser.id);
      });

      test("should return null for invalid refresh token", async () => {
        const session = await SessionService.getSessionByRefreshToken("invalid-refresh-token");
        expect(session).toBeNull();
      });
    });

    describe("updateSession", () => {
      test("should update session successfully", async () => {
        const updates = {
          last_activity: new Date(),
          user_agent: "Updated Browser",
        };

        const updatedSession = await SessionService.updateSession(testSession.id, updates);
        
        expect(updatedSession).toBeTruthy();
        expect(updatedSession.user_agent).toBe("Updated Browser");
      });

      test("should throw error for non-existent session", async () => {
        const nonExistentId = "12345678-1234-1234-1234-123456789012";
        
        await expect(
          SessionService.updateSession(nonExistentId, { last_activity: new Date() })
        ).rejects.toThrow("Session not found");
      });
    });

    describe("updateSessionActivity", () => {
      test("should update session activity by token", async () => {
        const result = await SessionService.updateSessionActivity(validToken);
        expect(result).toBe(true);
      });

      test("should update session activity by token hash", async () => {
        const tokenHash = crypto.createHash("sha256").update(validToken).digest("hex");
        const result = await SessionService.updateSessionActivity(tokenHash);
        expect(result).toBe(true);
      });

      test("should return false for invalid token", async () => {
        const result = await SessionService.updateSessionActivity("invalid-token");
        expect(result).toBe(false);
      });
    });

    describe("deactivateSession", () => {
      test("should deactivate session successfully", async () => {
        // Create a temporary session for deactivation test
        const tempSession = await Session.create({
          user_id: testUser.id,
          token_hash: crypto.createHash("sha256").update("temp-token").digest("hex"),
          expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
          user_agent: "Test Browser",
          ip_address: "127.0.0.1",
        });

        const result = await SessionService.deactivateSession(tempSession.id);
        expect(result).toBe(true);

        // Verify session is deactivated
        const deactivatedSession = await Session.findByPk(tempSession.id);
        expect(deactivatedSession.is_active).toBe(false);

        // Clean up
        await tempSession.destroy();
      });

      test("should return false for non-existent session", async () => {
        const nonExistentId = "12345678-1234-1234-1234-123456789012";
        const result = await SessionService.deactivateSession(nonExistentId);
        expect(result).toBe(false);
      });
    });

    describe("Cache Management", () => {
      test("should clear cache successfully", () => {
        expect(() => SessionService.clearCache()).not.toThrow();
      });

      test("should get session statistics", async () => {
        const stats = await SessionService.getSessionStats();
        
        expect(stats).toBeTruthy();
        expect(stats.database).toBeTruthy();
        expect(stats.cache).toBeTruthy();
        expect(typeof stats.database.total).toBe("string");
        expect(typeof stats.cache.keys).toBe("number");
        expect(stats.cache.stats).toBeTruthy();
      });
    });

    describe("Socket Management", () => {
      test("should handle socket connection tracking", async () => {
        const result = await SessionService.trackSocketConnection(validToken, "test-socket-id");
        // Should not throw error (socket tracking may fail if socket columns don't exist)
        expect(typeof result).toBe("boolean");
      });

      test("should handle socket disconnection tracking", async () => {
        const result = await SessionService.trackSocketDisconnection(validToken);
        // Should not throw error
        expect(typeof result).toBe("boolean");
      });

      test("should get active socket sessions", async () => {
        const sessions = await SessionService.getActiveSocketSessions();
        expect(Array.isArray(sessions)).toBe(true);
      });

      test("should handle user socket disconnection", async () => {
        const result = await SessionService.disconnectUserSockets(testUser.id);
        expect(typeof result).toBe("boolean");
      });
    });

    describe("Cleanup Operations", () => {
      test("should cleanup expired sessions", async () => {
        const result = await SessionService.cleanupExpiredSessions();
        expect(result).toBeTruthy();
        expect(typeof result.cleaned).toBe("number");
      });

      test("should cleanup old sessions", async () => {
        const result = await SessionService.cleanupOldSessions(30);
        expect(result).toBeTruthy();
        expect(typeof result.deleted).toBe("number");
      });
    });
  });

  describe("LoginHistoryService", () => {
    describe("Class Structure", () => {
      test("should be a class with static methods", () => {
        expect(typeof LoginHistoryService).toBe("function");
        expect(typeof LoginHistoryService.recordLogin).toBe("function");
        expect(typeof LoginHistoryService.getWeeklyStats).toBe("function");
        expect(typeof LoginHistoryService.getLoginHistory).toBe("function");
      });
    });

    describe("recordLogin", () => {
      test("should record login successfully", async () => {
        const loginRecord = await LoginHistoryService.recordLogin(
          testUser.id,
          "192.168.1.1",
          "Mozilla/5.0 Test Browser"
        );

        expect(loginRecord).toBeTruthy();
        expect(loginRecord.user_id).toBe(testUser.id);
        expect(loginRecord.ip_address).toBe("192.168.1.1");
        expect(loginRecord.user_agent).toBe("Mozilla/5.0 Test Browser");
        expect(loginRecord.login_timestamp).toBeTruthy();
      });

      test("should handle missing parameters gracefully", async () => {
        await expect(
          LoginHistoryService.recordLogin(testUser.id, null, null)
        ).resolves.toBeTruthy();
      });
    });

    describe("getWeeklyStats", () => {
      test("should return weekly statistics", async () => {
        const stats = await LoginHistoryService.getWeeklyStats(7);
        
        expect(Array.isArray(stats)).toBe(true);
        expect(stats).toHaveLength(7);
        
        stats.forEach(stat => {
          expect(stat).toHaveProperty("date");
          expect(stat).toHaveProperty("day");
          expect(stat).toHaveProperty("distinctUsers");
          expect(stat).toHaveProperty("totalLogins");
          expect(typeof stat.distinctUsers).toBe("number");
          expect(typeof stat.totalLogins).toBe("number");
        });
      });

      test("should handle custom days back parameter", async () => {
        const stats = await LoginHistoryService.getWeeklyStats(3);
        expect(stats).toHaveLength(3);
      });
    });

    describe("getLoginHistory", () => {
      test("should return paginated login history", async () => {
        const history = await LoginHistoryService.getLoginHistory({
          limit: 10,
          offset: 0,
        });

        expect(history).toBeTruthy();
        expect(Array.isArray(history.data)).toBe(true);
        expect(history.pagination).toBeTruthy();
        expect(typeof history.pagination.total).toBe("number");
        expect(typeof history.pagination.limit).toBe("number");
        expect(typeof history.pagination.offset).toBe("number");
        expect(typeof history.pagination.hasMore).toBe("boolean");
      });

      test("should filter by user ID", async () => {
        const history = await LoginHistoryService.getLoginHistory({
          userId: testUser.id,
          limit: 10,
        });

        expect(history).toBeTruthy();
        expect(Array.isArray(history.data)).toBe(true);
        
        // All records should be for the test user
        history.data.forEach(record => {
          expect(record.userId).toBe(testUser.id);
        });
      });

      test("should filter by date range", async () => {
        const startDate = new Date();
        startDate.setDate(startDate.getDate() - 1);
        const endDate = new Date();

        const history = await LoginHistoryService.getLoginHistory({
          startDate: startDate.toISOString(),
          endDate: endDate.toISOString(),
          limit: 10,
        });

        expect(history).toBeTruthy();
        expect(Array.isArray(history.data)).toBe(true);
      });

      test("should handle pagination parameters", async () => {
        const history = await LoginHistoryService.getLoginHistory({
          limit: 5,
          offset: 0,
        });

        expect(history.data.length).toBeLessThanOrEqual(5);
        expect(history.pagination.limit).toBe(5);
        expect(history.pagination.offset).toBe(0);
      });
    });
  });

  describe("Service Export Compatibility", () => {
    test("should export SessionService correctly", () => {
      expect(SessionService).toBeDefined();
      expect(typeof SessionService).toBe("function");
    });

    test("should export LoginHistoryService correctly", () => {
      expect(LoginHistoryService).toBeDefined();
      expect(typeof LoginHistoryService).toBe("function");
    });

    test("should maintain all static methods", () => {
      // SessionService methods
      const sessionMethods = [
        "getSessionByToken",
        "getSessionByRefreshToken", 
        "updateSession",
        "updateSessionActivity",
        "invalidateSessionCache",
        "deactivateSession",
        "disconnectUserSockets",
        "trackSocketConnection",
        "trackSocketDisconnection",
        "getActiveSocketSessions",
        "cleanupExpiredSessions",
        "cleanupOldSessions",
        "getSessionStats",
        "clearCache"
      ];

      sessionMethods.forEach(method => {
        expect(typeof SessionService[method]).toBe("function");
      });

      // LoginHistoryService methods
      const loginHistoryMethods = [
        "recordLogin",
        "getWeeklyStats", 
        "getLoginHistory"
      ];

      loginHistoryMethods.forEach(method => {
        expect(typeof LoginHistoryService[method]).toBe("function");
      });
    });
  });

  describe("Error Handling", () => {
    test("SessionService should handle database errors gracefully", async () => {
      // Test with invalid session ID format
      await expect(
        SessionService.updateSession("invalid-id", {})
      ).rejects.toThrow();
    });

    test("LoginHistoryService should handle invalid parameters", async () => {
      // Test with invalid user ID
      await expect(
        LoginHistoryService.recordLogin("invalid-user-id", "127.0.0.1", "test")
      ).rejects.toThrow();
    });
  });

  describe("Integration Tests", () => {
    test("should work together for complete session lifecycle", async () => {
      // Record login
      const loginRecord = await LoginHistoryService.recordLogin(
        testUser.id,
        "127.0.0.1",
        "Integration Test Browser"
      );
      expect(loginRecord).toBeTruthy();

      // Get session by token
      const session = await SessionService.getSessionByToken(validToken);
      expect(session).toBeTruthy();
      expect(session.user_id).toBe(testUser.id);

      // Update session activity
      const activityResult = await SessionService.updateSessionActivity(validToken);
      expect(activityResult).toBe(true);

      // Get login history
      const history = await LoginHistoryService.getLoginHistory({
        userId: testUser.id,
        limit: 1,
      });
      expect(history.data.length).toBeGreaterThan(0);
    });
  });
});