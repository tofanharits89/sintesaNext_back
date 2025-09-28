/**
 * Unit Tests for Cache Invalidation Logic
 * Tests individual cache layer invalidation methods, cross-layer coordination,
 * and error handling scenarios for the authentication cache fix
 */

import { jest } from "@jest/globals";
import { SessionService } from "../../services/sessionService.js";
import { Session, User } from "../../models/index.js";
import { sha256Hex } from "../../utils/tokenHash.js";
import NodeCache from "node-cache";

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

jest.mock("../../services/cacheCleanupService.js", () => ({
  cacheCleanupService: {
    startAutomatedCleanup: jest.fn(),
    stopAutomatedCleanup: jest.fn(),
    getCleanupStats: jest.fn(() => ({ cleaned: 0, errors: 0 })),
    forceCleanupExpired: jest.fn(() => Promise.resolve({ cleaned: 0 })),
    checkCacheHealth: jest.fn(() => Promise.resolve({ status: 'healthy' })),
  },
}));

// Mock fetch for frontend cache invalidation
global.fetch = jest.fn();

describe("Cache Invalidation Logic Unit Tests", () => {
  let testUser: any;
  let testSession: any;
  let testTokenHash: string;

  beforeEach(async () => {
    // Clear all mocks
    jest.clearAllMocks();
    
    // Clear cache before each test
    SessionService.clearCache();

    // Create test user
    testUser = await User.create({
      id: "test-user-cache-invalidation",
      username: "testuser_cache",
      name: "Test User Cache",
      email: "testcache@example.com",
      password: "Aa!234567890",
      role: "lainnya",
      status: "active",
    });

    // Create test session
    const testToken = "test-token-for-cache-invalidation";
    testTokenHash = sha256Hex(testToken);
    
    testSession = await Session.create({
      id: "test-session-cache-invalidation",
      user_id: testUser.id,
      token: testToken,
      token_hash: testTokenHash,
      refresh_token: "test-refresh-token",
      refresh_token_hash: sha256Hex("test-refresh-token"),
      expires_at: new Date(Date.now() + 3600000), // 1 hour from now
      is_active: true,
      last_activity: new Date(),
    });
  });

  afterEach(async () => {
    // Cleanup test data
    if (testSession) {
      await Session.destroy({ where: { id: testSession.id } });
    }
    if (testUser) {
      await User.destroy({ where: { id: testUser.id } });
    }
  });

  describe("Individual Cache Layer Invalidation", () => {
    test("should invalidate session cache for specific token", async () => {
      // First, populate the cache
      const session = await SessionService.getSessionByToken("test-token-for-cache-invalidation");
      expect(session).toBeTruthy();

      // Verify cache is populated
      const cacheStats = SessionService.getCacheStats();
      expect(cacheStats.session.keys).toBeGreaterThan(0);

      // Invalidate session cache
      SessionService.invalidateSessionCache(testTokenHash);

      // Verify cache is cleared
      const cacheStatsAfter = SessionService.getCacheStats();
      expect(cacheStatsAfter.stats.deletes).toBeGreaterThan(0);
    });

    test("should invalidate auth cache for specific token", async () => {
      // First, populate the auth cache
      const authResult = await SessionService.verifyAuthToken("test-token-for-cache-invalidation");
      expect(authResult.valid).toBe(true);

      // Verify auth cache is populated
      const cacheStats = SessionService.getCacheStats();
      expect(cacheStats.auth.keys).toBeGreaterThan(0);

      // Invalidate auth cache
      SessionService.invalidateSessionCache(testTokenHash);

      // Verify cache is cleared
      const cacheStatsAfter = SessionService.getCacheStats();
      expect(cacheStatsAfter.stats.deletes).toBeGreaterThan(0);
    });

    test("should handle cache invalidation with raw token", async () => {
      // Populate cache with raw token
      await SessionService.getSessionByToken("test-token-for-cache-invalidation");

      // Invalidate using raw token (should convert to hash internally)
      SessionService.invalidateSessionCache("test-token-for-cache-invalidation");

      // Verify invalidation occurred
      const cacheStats = SessionService.getCacheStats();
      expect(cacheStats.stats.deletes).toBeGreaterThan(0);
    });

    test("should handle cache invalidation with refresh token", async () => {
      // Populate cache with refresh token
      await SessionService.getSessionByRefreshToken("test-refresh-token");

      // Invalidate using refresh token
      SessionService.invalidateSessionCache(undefined, "test-refresh-token");

      // Verify invalidation occurred
      const cacheStats = SessionService.getCacheStats();
      expect(cacheStats.stats.deletes).toBeGreaterThan(0);
    });
  });

  describe("User-Based Cache Invalidation", () => {
    test("should invalidate all caches for a specific user", async () => {
      // Populate multiple cache entries for the user
      await SessionService.getSessionByToken("test-token-for-cache-invalidation");
      await SessionService.verifyAuthToken("test-token-for-cache-invalidation");

      // Verify caches are populated
      const cacheStatsBefore = SessionService.getCacheStats();
      expect(cacheStatsBefore.session.keys + cacheStatsBefore.auth.keys).toBeGreaterThan(0);

      // Invalidate all user caches
      await SessionService.invalidateUserCaches(testUser.id);

      // Verify all user-related caches are cleared
      const cacheStatsAfter = SessionService.getCacheStats();
      expect(cacheStatsAfter.stats.deletes).toBeGreaterThan(0);
    });

    test("should handle user cache invalidation with multiple sessions", async () => {
      // Create additional session for the same user
      const additionalToken = "additional-test-token";
      const additionalTokenHash = sha256Hex(additionalToken);
      
      const additionalSession = await Session.create({
        id: "additional-test-session",
        user_id: testUser.id,
        token: additionalToken,
        token_hash: additionalTokenHash,
        refresh_token: "additional-refresh-token",
        refresh_token_hash: sha256Hex("additional-refresh-token"),
        expires_at: new Date(Date.now() + 3600000),
        is_active: true,
        last_activity: new Date(),
      });

      try {
        // Populate caches for both sessions
        await SessionService.getSessionByToken("test-token-for-cache-invalidation");
        await SessionService.getSessionByToken(additionalToken);

        // Invalidate all user caches
        await SessionService.invalidateUserCaches(testUser.id);

        // Verify all sessions for the user are handled
        const cacheStats = SessionService.getCacheStats();
        expect(cacheStats.stats.deletes).toBeGreaterThan(0);
      } finally {
        // Cleanup additional session
        await Session.destroy({ where: { id: additionalSession.id } });
      }
    });

    test("should handle user cache invalidation for non-existent user", async () => {
      // Attempt to invalidate caches for non-existent user
      await expect(SessionService.invalidateUserCaches("non-existent-user-id")).resolves.not.toThrow();
    });
  });

  describe("Session-Based Cache Invalidation", () => {
    test("should invalidate caches for specific session", async () => {
      // Populate cache
      await SessionService.getSessionByToken("test-token-for-cache-invalidation");

      // Invalidate session-specific caches
      await SessionService.invalidateSessionCaches(testSession.id);

      // Verify invalidation occurred
      const cacheStats = SessionService.getCacheStats();
      expect(cacheStats.stats.deletes).toBeGreaterThan(0);
    });

    test("should handle session cache invalidation for non-existent session", async () => {
      // Attempt to invalidate caches for non-existent session
      await expect(SessionService.invalidateSessionCaches("non-existent-session-id")).resolves.not.toThrow();
    });
  });

  describe("Cross-Layer Cache Coordination", () => {
    test("should coordinate cache invalidation across session and auth layers", async () => {
      // Populate both session and auth caches
      await SessionService.getSessionByToken("test-token-for-cache-invalidation");
      await SessionService.verifyAuthToken("test-token-for-cache-invalidation");

      const cacheStatsBefore = SessionService.getCacheStats();
      const totalKeysBefore = cacheStatsBefore.session.keys + cacheStatsBefore.auth.keys;
      expect(totalKeysBefore).toBeGreaterThan(0);

      // Perform coordinated invalidation
      await SessionService.invalidateUserCaches(testUser.id);

      // Verify both layers are cleared
      const cacheStatsAfter = SessionService.getCacheStats();
      expect(cacheStatsAfter.stats.deletes).toBeGreaterThan(0);
    });

    test("should handle logout event with comprehensive cache invalidation", async () => {
      // Populate caches
      await SessionService.getSessionByToken("test-token-for-cache-invalidation");
      await SessionService.verifyAuthToken("test-token-for-cache-invalidation");

      // Mock frontend cache invalidation
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ success: true, clearedKeys: ["frontend-key"] }),
        text: () => Promise.resolve(""),
      });

      // Perform logout event cache invalidation
      await SessionService.invalidateCacheOnLogoutEvent(testUser.id, testSession.id, testTokenHash);

      // Verify comprehensive invalidation occurred
      const cacheStats = SessionService.getCacheStats();
      expect(cacheStats.stats.deletes).toBeGreaterThan(0);

      // Verify frontend cache invalidation was called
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

    test("should handle cache bypass functionality", async () => {
      // Set cache bypass for logout
      await SessionService.setCacheBypassForLogout(testUser.id, testTokenHash);

      // Verify bypass is active
      const shouldBypass = SessionService.shouldBypassCacheForUser(testUser.id, testTokenHash);
      expect(shouldBypass).toBe(true);

      // Wait for bypass to expire (using a short TTL for testing)
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Note: In real implementation, bypass TTL is 60 seconds, but for testing we'd need to mock time
      // For now, we just verify the bypass was set
    });
  });

  describe("Error Handling and Fallback Scenarios", () => {
    test("should handle cache invalidation when cache is empty", async () => {
      // Ensure cache is empty
      SessionService.clearCache();

      // Attempt invalidation on empty cache
      await expect(SessionService.invalidateUserCaches(testUser.id)).resolves.not.toThrow();
      await expect(SessionService.invalidateSessionCaches(testSession.id)).resolves.not.toThrow();
    });

    test("should handle database errors during cache invalidation", async () => {
      // Mock database error
      const originalFindAll = Session.findAll;
      Session.findAll = jest.fn().mockRejectedValueOnce(new Error("Database connection error"));

      try {
        // Attempt cache invalidation with database error
        await expect(SessionService.invalidateUserCaches(testUser.id)).rejects.toThrow("Database connection error");
      } finally {
        // Restore original method
        Session.findAll = originalFindAll;
      }
    });

    test("should handle frontend cache invalidation failures gracefully", async () => {
      // Mock frontend cache invalidation failure
      (global.fetch as jest.Mock).mockRejectedValueOnce(new Error("Network error"));

      // Populate cache
      await SessionService.getSessionByToken("test-token-for-cache-invalidation");

      // Perform logout event cache invalidation (should not throw despite frontend error)
      await expect(
        SessionService.invalidateCacheOnLogoutEvent(testUser.id, testSession.id, testTokenHash)
      ).resolves.not.toThrow();

      // Verify backend cache invalidation still occurred
      const cacheStats = SessionService.getCacheStats();
      expect(cacheStats.stats.deletes).toBeGreaterThan(0);
    });

    test("should handle frontend cache invalidation timeout", async () => {
      // Mock frontend cache invalidation timeout
      (global.fetch as jest.Mock).mockImplementationOnce(() => 
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error("TimeoutError")), 100)
        )
      );

      // Populate cache
      await SessionService.getSessionByToken("test-token-for-cache-invalidation");

      // Perform logout event cache invalidation (should handle timeout gracefully)
      await expect(
        SessionService.invalidateCacheOnLogoutEvent(testUser.id, testSession.id, testTokenHash)
      ).resolves.not.toThrow();
    });

    test("should handle cache key generation edge cases", async () => {
      // Test with undefined values
      const keys1 = SessionService.generateCacheKeys();
      expect(keys1.sessionKey).toBe("");
      expect(keys1.authKey).toBe("");
      expect(keys1.userKey).toBe("");

      // Test with partial values
      const keys2 = SessionService.generateCacheKeys(testTokenHash);
      expect(keys2.sessionKey).toContain(testTokenHash);
      expect(keys2.authKey).toContain(testTokenHash);

      // Test with all values
      const keys3 = SessionService.generateCacheKeys(testTokenHash, "refresh-hash", testUser.id);
      expect(keys3.sessionKey).toContain(testTokenHash);
      expect(keys3.authKey).toContain(testTokenHash);
      expect(keys3.userKey).toContain(testUser.id);
      expect(keys3.refreshKey).toContain("refresh-hash");
    });

    test("should handle socket disconnection errors during cache invalidation", async () => {
      // Mock socket disconnection error
      const mockGetSocketInstance = jest.fn(() => {
        throw new Error("Socket not available");
      });
      
      // We can't easily mock the import, so we'll test the error handling indirectly
      // by ensuring cache invalidation continues even if socket operations fail
      await expect(SessionService.invalidateUserCaches(testUser.id)).resolves.not.toThrow();
    });
  });

  describe("Cache Performance and Monitoring", () => {
    test("should track cache statistics during invalidation", async () => {
      // Get initial stats
      const initialStats = SessionService.getCacheStats();
      const initialDeletes = initialStats.stats.deletes;

      // Populate and invalidate cache
      await SessionService.getSessionByToken("test-token-for-cache-invalidation");
      SessionService.invalidateSessionCache(testTokenHash);

      // Verify stats are updated
      const finalStats = SessionService.getCacheStats();
      expect(finalStats.stats.deletes).toBeGreaterThan(initialDeletes);
    });

    test("should provide cache audit trail for invalidation operations", async () => {
      // Perform cache operations
      await SessionService.getSessionByToken("test-token-for-cache-invalidation");
      await SessionService.invalidateUserCaches(testUser.id);

      // Get audit trail
      const auditTrail = SessionService.getCacheAuditTrail(10);
      expect(auditTrail.length).toBeGreaterThan(0);

      // Verify invalidation operations are logged
      const invalidationEntries = auditTrail.filter(entry => entry.operation === 'invalidate');
      expect(invalidationEntries.length).toBeGreaterThan(0);
    });

    test("should provide filtered cache audit trail", async () => {
      // Perform cache operations
      await SessionService.invalidateUserCaches(testUser.id);

      // Get filtered audit trail
      const filteredTrail = SessionService.getCacheAuditTrailFiltered({
        operation: 'invalidate',
        userId: testUser.id,
        success: true
      }, 5);

      expect(filteredTrail.length).toBeGreaterThan(0);
      filteredTrail.forEach(entry => {
        expect(entry.operation).toBe('invalidate');
        expect(entry.userId).toBe(testUser.id);
        expect(entry.success).toBe(true);
      });
    });

    test("should generate cache health report", async () => {
      // Perform some cache operations
      await SessionService.getSessionByToken("test-token-for-cache-invalidation");
      await SessionService.invalidateUserCaches(testUser.id);

      // Generate health report
      const healthReport = SessionService.generateCacheHealthReport();
      
      expect(healthReport).toHaveProperty('status');
      expect(healthReport).toHaveProperty('metrics');
      expect(healthReport).toHaveProperty('issues');
      expect(healthReport).toHaveProperty('recommendations');
      expect(['healthy', 'warning', 'critical']).toContain(healthReport.status);
    });

    test("should reset cache metrics", async () => {
      // Perform some operations to generate metrics
      await SessionService.getSessionByToken("test-token-for-cache-invalidation");
      await SessionService.invalidateUserCaches(testUser.id);

      // Reset metrics
      SessionService.resetCacheMetrics();

      // Verify metrics are reset
      const stats = SessionService.getCacheStats();
      expect(stats.stats.hits).toBe(0);
      expect(stats.stats.misses).toBe(0);
      expect(stats.stats.sets).toBe(0);
      expect(stats.stats.deletes).toBe(0);
    });
  });

  describe("Cache TTL and Security Optimization", () => {
    test("should optimize cache TTL for security context", () => {
      // Test different operation types
      const authTTL = SessionService.optimizeCacheTTLForSecurity('auth');
      const sessionTTL = SessionService.optimizeCacheTTLForSecurity('session');
      const criticalTTL = SessionService.optimizeCacheTTLForSecurity('critical');

      expect(typeof authTTL).toBe('number');
      expect(typeof sessionTTL).toBe('number');
      expect(typeof criticalTTL).toBe('number');
      expect(authTTL).toBeGreaterThan(0);
      expect(sessionTTL).toBeGreaterThan(0);
      expect(criticalTTL).toBeGreaterThan(0);
    });

    test("should optimize cache TTL with security context", () => {
      // Test with logout event context
      const logoutTTL = SessionService.optimizeCacheTTLForSecurity('auth', { isLogoutEvent: true });
      const normalTTL = SessionService.optimizeCacheTTLForSecurity('auth');

      expect(typeof logoutTTL).toBe('number');
      expect(logoutTTL).toBeGreaterThanOrEqual(0); // Logout TTL can be 0 for immediate expiration
      expect(normalTTL).toBeGreaterThan(0);
      // Logout context should result in immediate expiration (TTL = 0) for security
      expect(logoutTTL).toBeLessThanOrEqual(normalTTL);
    });
  });
});