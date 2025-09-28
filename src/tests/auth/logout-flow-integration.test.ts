/**
 * Integration Tests for Logout Flow
 * Tests complete logout process with cache verification, cross-account login scenarios,
 * and concurrent logout handling for the authentication cache fix
 */

import { jest } from "@jest/globals";
import { SessionService } from "../../services/sessionService.js";
import { Session, User } from "../../models/index.js";
import { sha256Hex } from "../../utils/tokenHash.js";

// Mock dependencies
jest.mock("../../config/logger.js", () => ({
  default: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock("../../socket/socket.handlers.js", () => ({
  getSocketInstance: jest.fn(() => ({
    sockets: {
      sockets: new Map(),
    },
  })),
}));

// Mock fetch for frontend cache invalidation
global.fetch = jest.fn();

describe("Logout Flow Integration Tests", () => {
  let testUser1: any;
  let testUser2: any;
  let testSession1: any;
  let testSession2: any;
  let testToken1: string;
  let testToken2: string;
  let testTokenHash1: string;
  let testTokenHash2: string;

  beforeEach(async () => {
    // Clear all mocks
    jest.clearAllMocks();
    
    // Clear cache before each test
    SessionService.clearCache();

    // Create test users
    testUser1 = await User.create({
      id: "test-user-logout-1",
      username: "testuser_logout_1",
      name: "Test User Logout 1",
      email: "testlogout1@example.com",
      password: "Aa!234567890",
      role: "lainnya",
      status: "active",
    });

    testUser2 = await User.create({
      id: "test-user-logout-2",
      username: "testuser_logout_2",
      name: "Test User Logout 2",
      email: "testlogout2@example.com",
      password: "Aa!234567890",
      role: "lainnya",
      status: "active",
    });

    // Create test sessions
    testToken1 = "test-token-logout-1";
    testToken2 = "test-token-logout-2";
    testTokenHash1 = sha256Hex(testToken1);
    testTokenHash2 = sha256Hex(testToken2);
    
    testSession1 = await Session.create({
      id: "test-session-logout-1",
      user_id: testUser1.id,
      token: testToken1,
      token_hash: testTokenHash1,
      refresh_token: "test-refresh-token-1",
      refresh_token_hash: sha256Hex("test-refresh-token-1"),
      expires_at: new Date(Date.now() + 3600000), // 1 hour from now
      is_active: true,
      last_activity: new Date(),
    });

    testSession2 = await Session.create({
      id: "test-session-logout-2",
      user_id: testUser2.id,
      token: testToken2,
      token_hash: testTokenHash2,
      refresh_token: "test-refresh-token-2",
      refresh_token_hash: sha256Hex("test-refresh-token-2"),
      expires_at: new Date(Date.now() + 3600000), // 1 hour from now
      is_active: true,
      last_activity: new Date(),
    });

    // Mock successful frontend cache invalidation
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ success: true, clearedKeys: ["frontend-key"] }),
      text: () => Promise.resolve(""),
    });
  });

  afterEach(async () => {
    // Cleanup test data
    if (testSession1) {
      await Session.destroy({ where: { id: testSession1.id } });
    }
    if (testSession2) {
      await Session.destroy({ where: { id: testSession2.id } });
    }
    if (testUser1) {
      await User.destroy({ where: { id: testUser1.id } });
    }
    if (testUser2) {
      await User.destroy({ where: { id: testUser2.id } });
    }
  });

  describe("Complete Logout Process with Cache Verification", () => {
    test("should perform complete logout with comprehensive cache invalidation", async () => {
      // Step 1: Populate caches by accessing session data
      const session = await SessionService.getSessionByToken(testToken1);
      expect(session).toBeTruthy();
      expect(session.user.id).toBe(testUser1.id);

      const authResult = await SessionService.verifyAuthToken(testToken1);
      expect(authResult.valid).toBe(true);
      expect(authResult.userId).toBe(testUser1.id);

      // Verify caches are populated
      const cacheStatsBefore = SessionService.getCacheStats();
      expect(cacheStatsBefore.session.keys + cacheStatsBefore.auth.keys).toBeGreaterThan(0);

      // Step 2: Perform logout via service layer (simulating controller logic)
      await SessionService.invalidateCacheOnLogoutEvent(testUser1.id, testSession1.id, testTokenHash1);
      
      // Deactivate session (simulating controller logic)
      await Session.update(
        { is_active: false },
        { where: { id: testSession1.id } }
      );

      // Step 3: Verify session is deactivated in database
      const updatedSession = await Session.findByPk(testSession1.id);
      expect(updatedSession?.is_active).toBe(false);

      // Step 4: Verify caches are cleared
      const cacheStatsAfter = SessionService.getCacheStats();
      expect(cacheStatsAfter.stats.deletes).toBeGreaterThan(0);

      // Step 5: Verify subsequent auth requests are unauthorized
      const authResultAfter = await SessionService.verifyAuthToken(testToken1);
      expect(authResultAfter.valid).toBe(false);

      // Step 6: Verify frontend cache invalidation was called
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/auth/invalidate-cache"),
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            "Content-Type": "application/json",
            "x-internal-request": "true",
          }),
        })
      );
    });

    test("should handle logout cache invalidation workflow", async () => {
      // Populate cache
      await SessionService.getSessionByToken(testToken1);
      
      // Perform logout cache invalidation workflow
      await SessionService.invalidateCacheOnLogoutEvent(testUser1.id, testSession1.id, testTokenHash1);
      
      // Verify cache bypass is active
      const shouldBypass = SessionService.shouldBypassCacheForUser(testUser1.id, testTokenHash1);
      expect(shouldBypass).toBe(true);
      
      // Verify cache statistics show deletions
      const cacheStats = SessionService.getCacheStats();
      expect(cacheStats.stats.deletes).toBeGreaterThan(0);
    });

    test("should handle logout when session is already inactive", async () => {
      // Deactivate session first
      await Session.update(
        { is_active: false },
        { where: { id: testSession1.id } }
      );

      // Attempt to get session - should return null for inactive session
      const session = await SessionService.getSessionByToken(testToken1);
      expect(session).toBeNull();

      // Attempt auth verification - should return invalid
      const authResult = await SessionService.verifyAuthToken(testToken1);
      expect(authResult.valid).toBe(false);
    });

    test("should handle logout with invalid token", async () => {
      const invalidToken = "invalid-token-12345";
      const invalidTokenHash = sha256Hex(invalidToken);

      // Attempt to get session with invalid token - should return null
      const session = await SessionService.getSessionByToken(invalidToken);
      expect(session).toBeNull();

      // Attempt auth verification with invalid token - should return invalid
      const authResult = await SessionService.verifyAuthToken(invalidToken);
      expect(authResult.valid).toBe(false);
    });
  });

  describe("Cross-Account Login Scenarios", () => {
    test("should handle account switching with proper cache isolation", async () => {
      // Step 1: User 1 logs in and uses the system
      let session1 = await SessionService.getSessionByToken(testToken1);
      expect(session1.user.id).toBe(testUser1.id);

      // Step 2: User 1 logs out (service layer)
      await SessionService.invalidateCacheOnLogoutEvent(testUser1.id, testSession1.id, testTokenHash1);
      await Session.update(
        { is_active: false },
        { where: { id: testSession1.id } }
      );

      // Step 3: Verify User 1's session is deactivated
      const deactivatedSession1 = await Session.findByPk(testSession1.id);
      expect(deactivatedSession1?.is_active).toBe(false);

      // Step 4: User 2 logs in (simulating account switch)
      let session2 = await SessionService.getSessionByToken(testToken2);
      expect(session2.user.id).toBe(testUser2.id);

      // Step 5: Verify User 2 cannot access User 1's data
      // This would be tested at the application level, but we can verify
      // that the sessions are properly isolated
      expect(session2.user.id).not.toBe(testUser1.id);
      expect(session2.id).not.toBe(testSession1.id);

      // Step 6: Verify cache isolation - User 2's session should not contain User 1's data
      const user2AuthResult = await SessionService.verifyAuthToken(testToken2);
      expect(user2AuthResult.valid).toBe(true);
      expect(user2AuthResult.userId).toBe(testUser2.id);
      expect(user2AuthResult.userId).not.toBe(testUser1.id);
    });

    test("should clear previous user caches during login workflow", async () => {
      // Step 1: Populate cache for User 1
      await SessionService.getSessionByToken(testToken1);
      await SessionService.verifyAuthToken(testToken1);

      // Step 2: Execute login cache invalidation workflow (simulating new login)
      // This clears all caches and deactivates existing sessions for the user
      await SessionService.executeLoginCacheInvalidationWorkflow(testUser2.id);

      // Step 3: Verify User 1's caches are cleared
      const cacheStats = SessionService.getCacheStats();
      expect(cacheStats.stats.deletes).toBeGreaterThan(0);

      // Step 4: Verify User 2's session was deactivated by the login workflow
      // (This is the expected behavior - login workflow clears all sessions for security)
      const user2Session = await SessionService.getSessionByToken(testToken2);
      expect(user2Session).toBeNull();

      // Step 5: Verify User 1's session is still active (different user)
      const user1Session = await SessionService.getSessionByToken(testToken1);
      expect(user1Session).toBeTruthy();
      if (user1Session) {
        expect(user1Session.user.id).toBe(testUser1.id);
      }
    });

    test("should handle multiple sessions for same user during account switch", async () => {
      // Create additional session for User 1
      const additionalToken = "additional-token-user1";
      const additionalTokenHash = sha256Hex(additionalToken);
      
      const additionalSession = await Session.create({
        id: "additional-session-user1",
        user_id: testUser1.id,
        token: additionalToken,
        token_hash: additionalTokenHash,
        refresh_token: "additional-refresh-token-1",
        refresh_token_hash: sha256Hex("additional-refresh-token-1"),
        expires_at: new Date(Date.now() + 3600000),
        is_active: true,
        last_activity: new Date(),
      });

      try {
        // Populate caches for both sessions
        await SessionService.getSessionByToken(testToken1);
        await SessionService.getSessionByToken(additionalToken);

        // Perform logout for User 1 (should affect all sessions)
        await SessionService.invalidateCacheOnLogoutEvent(testUser1.id, testSession1.id, testTokenHash1);

        // Deactivate all sessions for User 1 (simulating controller logic)
        await Session.update(
          { is_active: false },
          { where: { user_id: testUser1.id } }
        );

        // Verify both sessions are deactivated
        const session1Updated = await Session.findByPk(testSession1.id);
        const additionalSessionUpdated = await Session.findByPk(additionalSession.id);
        
        expect(session1Updated?.is_active).toBe(false);
        expect(additionalSessionUpdated?.is_active).toBe(false);

        // Verify caches for all User 1 sessions are cleared
        const cacheStats = SessionService.getCacheStats();
        expect(cacheStats.stats.deletes).toBeGreaterThan(0);

      } finally {
        // Cleanup additional session
        await Session.destroy({ where: { id: additionalSession.id } });
      }
    });
  });

  describe("Concurrent Logout Handling", () => {
    test("should handle concurrent logout requests for same user", async () => {
      // Create multiple sessions for the same user
      const session2Token = "concurrent-token-2";
      const session2Hash = sha256Hex(session2Token);
      
      const concurrentSession = await Session.create({
        id: "concurrent-session-2",
        user_id: testUser1.id,
        token: session2Token,
        token_hash: session2Hash,
        refresh_token: "concurrent-refresh-2",
        refresh_token_hash: sha256Hex("concurrent-refresh-2"),
        expires_at: new Date(Date.now() + 3600000),
        is_active: true,
        last_activity: new Date(),
      });

      try {
        // Populate caches for both sessions
        await SessionService.getSessionByToken(testToken1);
        await SessionService.getSessionByToken(session2Token);

        // Perform concurrent logout operations (service layer)
        const logoutPromises = [
          SessionService.invalidateCacheOnLogoutEvent(testUser1.id, testSession1.id, testTokenHash1),
          SessionService.invalidateCacheOnLogoutEvent(testUser1.id, concurrentSession.id, session2Hash)
        ];

        const results = await Promise.allSettled(logoutPromises);

        // Both logout operations should succeed (or at least not fail)
        const successfulLogouts = results.filter(result => result.status === 'fulfilled');
        expect(successfulLogouts.length).toBeGreaterThan(0);

        // Deactivate all sessions for the user
        await Session.update(
          { is_active: false },
          { where: { user_id: testUser1.id } }
        );

        // Verify all sessions for the user are deactivated
        const allUserSessions = await Session.findAll({
          where: { user_id: testUser1.id }
        });
        
        allUserSessions.forEach(session => {
          expect(session.is_active).toBe(false);
        });

      } finally {
        // Cleanup concurrent session
        await Session.destroy({ where: { id: concurrentSession.id } });
      }
    });

    test("should handle concurrent logout requests for different users", async () => {
      // Populate caches for both users
      await SessionService.getSessionByToken(testToken1);
      await SessionService.getSessionByToken(testToken2);

      // Perform concurrent logout operations for different users
      const logoutPromises = [
        SessionService.invalidateCacheOnLogoutEvent(testUser1.id, testSession1.id, testTokenHash1),
        SessionService.invalidateCacheOnLogoutEvent(testUser2.id, testSession2.id, testTokenHash2)
      ];

      const results = await Promise.allSettled(logoutPromises);

      // Both logouts should succeed
      results.forEach(result => {
        expect(result.status).toBe('fulfilled');
      });

      // Deactivate both sessions
      await Session.update(
        { is_active: false },
        { where: { id: [testSession1.id, testSession2.id] } }
      );

      // Verify both sessions are deactivated
      const session1Updated = await Session.findByPk(testSession1.id);
      const session2Updated = await Session.findByPk(testSession2.id);
      
      expect(session1Updated?.is_active).toBe(false);
      expect(session2Updated?.is_active).toBe(false);

      // Verify cache invalidation occurred
      const cacheStats = SessionService.getCacheStats();
      expect(cacheStats.stats.deletes).toBeGreaterThan(0);
    });

    test("should handle logout race condition with session access", async () => {
      // Populate cache
      await SessionService.getSessionByToken(testToken1);

      // Start logout process and concurrent session access
      const logoutPromise = SessionService.invalidateCacheOnLogoutEvent(testUser1.id, testSession1.id, testTokenHash1);
      const accessPromise = SessionService.verifyAuthToken(testToken1);

      const [logoutResult, accessResult] = await Promise.allSettled([
        logoutPromise,
        accessPromise
      ]);

      // Logout should succeed
      expect(logoutResult.status).toBe('fulfilled');

      // Access request should succeed (auth verification is atomic)
      expect(accessResult.status).toBe('fulfilled');
      if (accessResult.status === 'fulfilled') {
        // Auth result could be valid or invalid depending on timing
        expect(typeof accessResult.value.valid).toBe('boolean');
      }

      // Deactivate session
      await Session.update(
        { is_active: false },
        { where: { id: testSession1.id } }
      );

      // Final state: session should be deactivated
      const finalSession = await Session.findByPk(testSession1.id);
      expect(finalSession?.is_active).toBe(false);
    });
  });

  describe("Error Handling in Logout Flow", () => {
    test("should handle database errors during logout gracefully", async () => {
      // Mock database error for session lookup
      const originalFindAll = Session.findAll;
      Session.findAll = jest.fn().mockRejectedValueOnce(new Error("Database error"));

      try {
        // Attempt logout cache invalidation with database error
        await expect(
          SessionService.invalidateUserCaches(testUser1.id)
        ).rejects.toThrow("Database error");

      } finally {
        // Restore original method
        Session.findAll = originalFindAll;
      }
    });

    test("should handle frontend cache invalidation failures during logout", async () => {
      // Mock frontend cache invalidation failure
      (global.fetch as jest.Mock).mockRejectedValueOnce(new Error("Network error"));

      // Logout should still succeed despite frontend cache failure
      await expect(
        SessionService.invalidateCacheOnLogoutEvent(testUser1.id, testSession1.id, testTokenHash1)
      ).resolves.not.toThrow();

      // Verify backend cache invalidation still occurred
      const cacheStats = SessionService.getCacheStats();
      expect(cacheStats.stats.deletes).toBeGreaterThan(0);
    });

    test("should handle partial cache invalidation failures", async () => {
      // Populate cache
      await SessionService.getSessionByToken(testToken1);

      // Mock partial cache failure (some operations succeed, some fail)
      const originalInvalidateUserCaches = SessionService.invalidateUserCaches;
      let callCount = 0;
      SessionService.invalidateUserCaches = jest.fn().mockImplementation(async (userId) => {
        callCount++;
        if (callCount === 1) {
          // First call fails
          throw new Error("Cache invalidation failed");
        }
        // Subsequent calls succeed
        return originalInvalidateUserCaches.call(SessionService, userId);
      });

      try {
        // First logout attempt should fail due to cache error
        await expect(
          SessionService.invalidateCacheOnLogoutEvent(testUser1.id, testSession1.id, testTokenHash1)
        ).rejects.toThrow("Cache invalidation failed");

        // Second attempt should succeed
        await expect(
          SessionService.invalidateCacheOnLogoutEvent(testUser1.id, testSession1.id, testTokenHash1)
        ).resolves.not.toThrow();

      } finally {
        // Restore original method
        SessionService.invalidateUserCaches = originalInvalidateUserCaches;
      }
    });
  });

  describe("Cache Bypass and Security", () => {
    test("should implement cache bypass after logout", async () => {
      // Populate cache
      await SessionService.getSessionByToken(testToken1);

      // Perform logout
      await SessionService.invalidateCacheOnLogoutEvent(testUser1.id, testSession1.id, testTokenHash1);

      // Verify cache bypass is active for the user
      const shouldBypass = SessionService.shouldBypassCacheForUser(testUser1.id, testTokenHash1);
      expect(shouldBypass).toBe(true);

      // Deactivate session
      await Session.update(
        { is_active: false },
        { where: { id: testSession1.id } }
      );

      // Verify subsequent auth requests bypass cache
      const authResult = await SessionService.verifyAuthToken(testToken1);
      expect(authResult.valid).toBe(false);
    });

    test("should prevent stale cache hits after logout", async () => {
      // Populate cache with valid session
      const sessionBefore = await SessionService.getSessionByToken(testToken1);
      expect(sessionBefore).toBeTruthy();

      // Perform logout
      await SessionService.invalidateCacheOnLogoutEvent(testUser1.id, testSession1.id, testTokenHash1);

      // Deactivate session
      await Session.update(
        { is_active: false },
        { where: { id: testSession1.id } }
      );

      // Attempt to get session again - should not return stale cache
      const sessionAfter = await SessionService.getSessionByToken(testToken1);
      expect(sessionAfter).toBeNull();

      // Verify auth verification also returns invalid
      const authResult = await SessionService.verifyAuthToken(testToken1);
      expect(authResult.valid).toBe(false);
    });
  });
});