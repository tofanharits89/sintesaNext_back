/**
 * End-to-End Authentication Flow Tests
 * Tests complete user journey for account switching, authentication isolation,
 * and performance tests for cache invalidation overhead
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

describe("End-to-End Authentication Flow Tests", () => {
  let testUsers: any[] = [];
  let testSessions: any[] = [];
  let testTokens: string[] = [];
  let testTokenHashes: string[] = [];

  beforeEach(async () => {
    // Clear all mocks
    jest.clearAllMocks();
    
    // Clear cache before each test
    SessionService.clearCache();

    // Create multiple test users for comprehensive testing
    for (let i = 1; i <= 3; i++) {
      const user = await User.create({
        id: `test-user-e2e-${i}`,
        username: `testuser_e2e_${i}`,
        name: `Test User E2E ${i}`,
        email: `teste2e${i}@example.com`,
        password: "Aa!234567890",
        role: i === 1 ? "admin" : "lainnya",
        status: "active",
      });
      testUsers.push(user);

      // Create test session for each user
      const token = `test-token-e2e-${i}`;
      const tokenHash = sha256Hex(token);
      testTokens.push(token);
      testTokenHashes.push(tokenHash);
      
      const session = await Session.create({
        id: `test-session-e2e-${i}`,
        user_id: user.id,
        token: token,
        token_hash: tokenHash,
        refresh_token: `test-refresh-token-${i}`,
        refresh_token_hash: sha256Hex(`test-refresh-token-${i}`),
        expires_at: new Date(Date.now() + 3600000), // 1 hour from now
        is_active: true,
        last_activity: new Date(),
      });
      testSessions.push(session);
    }

    // Mock successful frontend cache invalidation
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ success: true, clearedKeys: ["frontend-key"] }),
      text: () => Promise.resolve(""),
    });
  });

  afterEach(async () => {
    // Cleanup test data
    for (const session of testSessions) {
      await Session.destroy({ where: { id: session.id } });
    }
    for (const user of testUsers) {
      await User.destroy({ where: { id: user.id } });
    }
    
    // Reset arrays
    testUsers = [];
    testSessions = [];
    testTokens = [];
    testTokenHashes = [];
  });

  describe("User Journey Tests for Account Switching", () => {
    test("should handle complete user journey: login → use → logout → switch account", async () => {
      // Phase 1: User 1 logs in and uses the system
      console.log("Phase 1: User 1 login and usage");
      
      // Simulate user 1 accessing the system
      const user1Session = await SessionService.getSessionByToken(testTokens[0]);
      expect(user1Session).toBeTruthy();
      expect(user1Session.user.id).toBe(testUsers[0].id);
      expect(user1Session.user.role).toBe("admin");

      // Simulate multiple API calls (cache population)
      const auth1 = await SessionService.verifyAuthToken(testTokens[0]);
      expect(auth1.valid).toBe(true);
      expect(auth1.userId).toBe(testUsers[0].id);
      expect(auth1.role).toBe("admin");

      // Verify cache is populated
      const cacheStatsPhase1 = SessionService.getCacheStats();
      expect(cacheStatsPhase1.session.keys + cacheStatsPhase1.auth.keys).toBeGreaterThan(0);

      // Phase 2: User 1 logs out
      console.log("Phase 2: User 1 logout");
      
      await SessionService.invalidateCacheOnLogoutEvent(testUsers[0].id, testSessions[0].id, testTokenHashes[0]);
      
      // Deactivate session
      await Session.update(
        { is_active: false },
        { where: { id: testSessions[0].id } }
      );

      // Verify logout completed
      const user1SessionAfterLogout = await SessionService.getSessionByToken(testTokens[0]);
      expect(user1SessionAfterLogout).toBeNull();

      const auth1AfterLogout = await SessionService.verifyAuthToken(testTokens[0]);
      expect(auth1AfterLogout.valid).toBe(false);

      // Phase 3: User 2 logs in (account switch)
      console.log("Phase 3: User 2 login (account switch)");
      
      // Execute login cache invalidation workflow for clean switch
      // Note: This deactivates all sessions for the user for security
      await SessionService.executeLoginCacheInvalidationWorkflow(testUsers[1].id);

      // Reactivate User 2's session (simulating new login)
      await Session.update(
        { is_active: true },
        { where: { id: testSessions[1].id } }
      );

      // User 2 accesses the system
      const user2Session = await SessionService.getSessionByToken(testTokens[1]);
      expect(user2Session).toBeTruthy();
      expect(user2Session.user.id).toBe(testUsers[1].id);
      expect(user2Session.user.role).toBe("lainnya");

      // Verify complete isolation - User 2 cannot access User 1's data
      expect(user2Session.user.id).not.toBe(testUsers[0].id);
      expect(user2Session.user.role).not.toBe("admin");

      // Phase 4: Verify no data leakage
      console.log("Phase 4: Verify data isolation");
      
      const auth2 = await SessionService.verifyAuthToken(testTokens[1]);
      expect(auth2.valid).toBe(true);
      expect(auth2.userId).toBe(testUsers[1].id);
      expect(auth2.role).toBe("lainnya");

      // Ensure User 1's token is still invalid
      const auth1Final = await SessionService.verifyAuthToken(testTokens[0]);
      expect(auth1Final.valid).toBe(false);

      console.log("User journey test completed successfully");
    });

    test("should handle rapid account switching between multiple users", async () => {
      // Simulate rapid switching between 3 users
      for (let round = 0; round < 2; round++) {
        console.log(`Account switching round ${round + 1}`);
        
        for (let i = 0; i < 3; i++) {
          // Login user i (cache invalidation workflow)
          await SessionService.executeLoginCacheInvalidationWorkflow(testUsers[i].id);
          
          // Reactivate session (simulating new login)
          await Session.update(
            { is_active: true },
            { where: { id: testSessions[i].id } }
          );
          
          const session = await SessionService.getSessionByToken(testTokens[i]);
          expect(session).toBeTruthy();
          expect(session.user.id).toBe(testUsers[i].id);

          // Use the system briefly
          const auth = await SessionService.verifyAuthToken(testTokens[i]);
          expect(auth.valid).toBe(true);
          expect(auth.userId).toBe(testUsers[i].id);

          // Logout
          await SessionService.invalidateCacheOnLogoutEvent(testUsers[i].id, testSessions[i].id, testTokenHashes[i]);
          
          // Deactivate session
          await Session.update(
            { is_active: false },
            { where: { id: testSessions[i].id } }
          );

          // Verify logout (before reactivating)
          const authAfterLogout = await SessionService.verifyAuthToken(testTokens[i]);
          expect(authAfterLogout.valid).toBe(false);

          // Reactivate for next round
          await Session.update(
            { is_active: true },
            { where: { id: testSessions[i].id } }
          );
        }
      }

      console.log("Rapid account switching test completed");
    });

    test("should handle concurrent user sessions with proper isolation", async () => {
      // Simulate multiple users using the system concurrently
      const concurrentOperations = testUsers.map(async (user, index) => {
        // Each user performs their own operations
        const session = await SessionService.getSessionByToken(testTokens[index]);
        expect(session.user.id).toBe(user.id);

        const auth = await SessionService.verifyAuthToken(testTokens[index]);
        expect(auth.userId).toBe(user.id);

        // Simulate some work
        await new Promise(resolve => setTimeout(resolve, 10));

        return { userId: user.id, sessionValid: !!session, authValid: auth.valid };
      });

      const results = await Promise.all(concurrentOperations);

      // Verify all users had valid sessions
      results.forEach((result, index) => {
        expect(result.userId).toBe(testUsers[index].id);
        expect(result.sessionValid).toBe(true);
        expect(result.authValid).toBe(true);
      });

      console.log("Concurrent user sessions test completed");
    });
  });

  describe("Authentication Isolation Between Different Users", () => {
    test("should maintain complete isolation between user sessions", async () => {
      // Populate caches for all users
      const sessions = await Promise.all(
        testTokens.map(token => SessionService.getSessionByToken(token))
      );

      const auths = await Promise.all(
        testTokens.map(token => SessionService.verifyAuthToken(token))
      );

      // Verify each user gets their own data
      sessions.forEach((session, index) => {
        expect(session.user.id).toBe(testUsers[index].id);
        expect(session.user.username).toBe(`testuser_e2e_${index + 1}`);
      });

      auths.forEach((auth, index) => {
        expect(auth.userId).toBe(testUsers[index].id);
        expect(auth.valid).toBe(true);
      });

      // Logout user 1
      await SessionService.invalidateCacheOnLogoutEvent(testUsers[0].id, testSessions[0].id, testTokenHashes[0]);
      await Session.update(
        { is_active: false },
        { where: { id: testSessions[0].id } }
      );

      // Verify user 1 is logged out but others remain active
      const auth1AfterLogout = await SessionService.verifyAuthToken(testTokens[0]);
      expect(auth1AfterLogout.valid).toBe(false);

      const auth2AfterUser1Logout = await SessionService.verifyAuthToken(testTokens[1]);
      expect(auth2AfterUser1Logout.valid).toBe(true);
      expect(auth2AfterUser1Logout.userId).toBe(testUsers[1].id);

      const auth3AfterUser1Logout = await SessionService.verifyAuthToken(testTokens[2]);
      expect(auth3AfterUser1Logout.valid).toBe(true);
      expect(auth3AfterUser1Logout.userId).toBe(testUsers[2].id);

      console.log("Authentication isolation test completed");
    });

    test("should prevent cross-user data access through cache", async () => {
      // Populate cache for user 1
      const user1Session = await SessionService.getSessionByToken(testTokens[0]);
      expect(user1Session.user.id).toBe(testUsers[0].id);

      // User 2 should not get user 1's data
      const user2Session = await SessionService.getSessionByToken(testTokens[1]);
      expect(user2Session.user.id).toBe(testUsers[1].id);
      expect(user2Session.user.id).not.toBe(testUsers[0].id);

      // Verify cache keys are properly isolated
      const cacheStats = SessionService.getCacheStats();
      expect(cacheStats.session.keys).toBeGreaterThan(0);

      // Each user should have their own cache entries
      const user1Auth = await SessionService.verifyAuthToken(testTokens[0]);
      const user2Auth = await SessionService.verifyAuthToken(testTokens[1]);

      expect(user1Auth.userId).toBe(testUsers[0].id);
      expect(user2Auth.userId).toBe(testUsers[1].id);
      expect(user1Auth.userId).not.toBe(user2Auth.userId);

      console.log("Cross-user data access prevention test completed");
    });

    test("should handle user role isolation correctly", async () => {
      // User 1 is admin, others are regular users
      const adminSession = await SessionService.getSessionByToken(testTokens[0]);
      const regularSession1 = await SessionService.getSessionByToken(testTokens[1]);
      const regularSession2 = await SessionService.getSessionByToken(testTokens[2]);

      expect(adminSession.user.role).toBe("admin");
      expect(regularSession1.user.role).toBe("lainnya");
      expect(regularSession2.user.role).toBe("lainnya");

      // Verify auth results maintain role isolation
      const adminAuth = await SessionService.verifyAuthToken(testTokens[0]);
      const regularAuth1 = await SessionService.verifyAuthToken(testTokens[1]);
      const regularAuth2 = await SessionService.verifyAuthToken(testTokens[2]);

      expect(adminAuth.role).toBe("admin");
      expect(regularAuth1.role).toBe("lainnya");
      expect(regularAuth2.role).toBe("lainnya");

      // Regular users should not have admin privileges
      expect(regularAuth1.role).not.toBe("admin");
      expect(regularAuth2.role).not.toBe("admin");

      console.log("User role isolation test completed");
    });
  });

  describe("Performance Tests for Cache Invalidation Overhead", () => {
    test("should measure cache invalidation performance impact", async () => {
      const iterations = 50;
      const performanceResults = {
        cacheHits: 0,
        cacheMisses: 0,
        invalidationTimes: [] as number[],
        sessionLookupTimes: [] as number[],
      };

      // Warm up cache
      for (let i = 0; i < testTokens.length; i++) {
        await SessionService.getSessionByToken(testTokens[i]);
      }

      // Measure cache invalidation performance
      for (let i = 0; i < iterations; i++) {
        const userIndex = i % testUsers.length;
        
        // Measure session lookup time (with cache)
        const lookupStart = Date.now();
        await SessionService.getSessionByToken(testTokens[userIndex]);
        const lookupTime = Date.now() - lookupStart;
        performanceResults.sessionLookupTimes.push(lookupTime);

        // Measure cache invalidation time
        const invalidationStart = Date.now();
        await SessionService.invalidateUserCaches(testUsers[userIndex].id);
        const invalidationTime = Date.now() - invalidationStart;
        performanceResults.invalidationTimes.push(invalidationTime);
      }

      // Get final cache statistics
      const finalStats = SessionService.getCacheStats();
      performanceResults.cacheHits = finalStats.stats.hits;
      performanceResults.cacheMisses = finalStats.stats.misses;

      // Calculate averages
      const avgInvalidationTime = performanceResults.invalidationTimes.reduce((a, b) => a + b, 0) / performanceResults.invalidationTimes.length;
      const avgLookupTime = performanceResults.sessionLookupTimes.reduce((a, b) => a + b, 0) / performanceResults.sessionLookupTimes.length;

      // Performance assertions
      expect(avgInvalidationTime).toBeLessThan(100); // Should be under 100ms
      expect(avgLookupTime).toBeLessThan(50); // Should be under 50ms
      expect(performanceResults.cacheHits).toBeGreaterThan(0);

      console.log(`Performance Results:
        - Average invalidation time: ${avgInvalidationTime.toFixed(2)}ms
        - Average lookup time: ${avgLookupTime.toFixed(2)}ms
        - Cache hits: ${performanceResults.cacheHits}
        - Cache misses: ${performanceResults.cacheMisses}
        - Hit rate: ${((performanceResults.cacheHits / (performanceResults.cacheHits + performanceResults.cacheMisses)) * 100).toFixed(2)}%`);
    });

    test("should measure concurrent cache operations performance", async () => {
      const concurrentUsers = 10;
      const operationsPerUser = 20;

      // Create additional test data for concurrent testing
      const concurrentUsers_data = [];
      const concurrentTokens = [];

      for (let i = 0; i < concurrentUsers; i++) {
        const user = await User.create({
          id: `concurrent-user-${i}`,
          username: `concurrent_${i}`,
          name: `Concurrent User ${i}`,
          email: `concurrent${i}@example.com`,
          password: "Aa!234567890",
          role: "lainnya",
          status: "active",
        });
        concurrentUsers_data.push(user);

        const token = `concurrent-token-${i}`;
        const tokenHash = sha256Hex(token);
        concurrentTokens.push(token);

        await Session.create({
          id: `concurrent-session-${i}`,
          user_id: user.id,
          token: token,
          token_hash: tokenHash,
          refresh_token: `concurrent-refresh-${i}`,
          refresh_token_hash: sha256Hex(`concurrent-refresh-${i}`),
          expires_at: new Date(Date.now() + 3600000),
          is_active: true,
          last_activity: new Date(),
        });
      }

      try {
        const startTime = Date.now();

        // Run concurrent operations
        const concurrentOperations = concurrentUsers_data.map(async (user, index) => {
          const userOperations = [];
          
          for (let op = 0; op < operationsPerUser; op++) {
            // Mix of session lookups and cache invalidations
            if (op % 3 === 0) {
              userOperations.push(SessionService.invalidateUserCaches(user.id));
            } else {
              userOperations.push(SessionService.getSessionByToken(concurrentTokens[index]));
            }
          }
          
          return Promise.all(userOperations);
        });

        await Promise.all(concurrentOperations);

        const totalTime = Date.now() - startTime;
        const totalOperations = concurrentUsers * operationsPerUser;
        const avgTimePerOperation = totalTime / totalOperations;

        // Performance assertions
        expect(avgTimePerOperation).toBeLessThan(20); // Should be under 20ms per operation
        expect(totalTime).toBeLessThan(5000); // Total should be under 5 seconds

        console.log(`Concurrent Performance Results:
          - Total time: ${totalTime}ms
          - Total operations: ${totalOperations}
          - Average time per operation: ${avgTimePerOperation.toFixed(2)}ms
          - Operations per second: ${(totalOperations / (totalTime / 1000)).toFixed(2)}`);

      } finally {
        // Cleanup concurrent test data
        for (let i = 0; i < concurrentUsers; i++) {
          await Session.destroy({ where: { id: `concurrent-session-${i}` } });
          await User.destroy({ where: { id: `concurrent-user-${i}` } });
        }
      }
    });

    test("should measure cache memory usage and cleanup efficiency", async () => {
      const initialStats = SessionService.getCacheStats();
      const initialCacheSize = initialStats.session.keys + initialStats.auth.keys;

      // Generate significant cache load
      const loadTestUsers = [];
      const loadTestTokens = [];

      for (let i = 0; i < 100; i++) {
        const user = await User.create({
          id: `load-user-${i}`,
          username: `load_${i}`,
          name: `Load User ${i}`,
          email: `load${i}@example.com`,
          password: "Aa!234567890",
          role: "lainnya",
          status: "active",
        });
        loadTestUsers.push(user);

        const token = `load-token-${i}`;
        const tokenHash = sha256Hex(token);
        loadTestTokens.push(token);

        await Session.create({
          id: `load-session-${i}`,
          user_id: user.id,
          token: token,
          token_hash: tokenHash,
          refresh_token: `load-refresh-${i}`,
          refresh_token_hash: sha256Hex(`load-refresh-${i}`),
          expires_at: new Date(Date.now() + 3600000),
          is_active: true,
          last_activity: new Date(),
        });
      }

      try {
        // Populate cache with all users
        await Promise.all(
          loadTestTokens.map(token => SessionService.getSessionByToken(token))
        );

        const afterLoadStats = SessionService.getCacheStats();
        const afterLoadCacheSize = afterLoadStats.session.keys + afterLoadStats.auth.keys;

        expect(afterLoadCacheSize).toBeGreaterThan(initialCacheSize);

        // Measure cleanup performance
        const cleanupStart = Date.now();
        
        // Invalidate half the users
        const usersToInvalidate = loadTestUsers.slice(0, 50);
        await Promise.all(
          usersToInvalidate.map(user => SessionService.invalidateUserCaches(user.id))
        );

        const cleanupTime = Date.now() - cleanupStart;

        const afterCleanupStats = SessionService.getCacheStats();
        const afterCleanupCacheSize = afterCleanupStats.session.keys + afterCleanupStats.auth.keys;

        // Verify cleanup efficiency
        expect(afterCleanupStats.stats.deletes).toBeGreaterThan(0);
        expect(cleanupTime).toBeLessThan(2000); // Should complete within 2 seconds

        console.log(`Cache Memory Usage Results:
          - Initial cache size: ${initialCacheSize}
          - After load cache size: ${afterLoadCacheSize}
          - After cleanup cache size: ${afterCleanupCacheSize}
          - Cleanup time: ${cleanupTime}ms
          - Cache entries deleted: ${afterCleanupStats.stats.deletes}`);

      } finally {
        // Cleanup load test data
        for (let i = 0; i < 100; i++) {
          await Session.destroy({ where: { id: `load-session-${i}` } });
          await User.destroy({ where: { id: `load-user-${i}` } });
        }
      }
    });

    test("should verify cache health under stress conditions", async () => {
      const stressTestDuration = 2000; // 2 seconds
      const operationInterval = 10; // Every 10ms
      let operationCount = 0;
      let errorCount = 0;

      const stressTestPromise = new Promise<void>((resolve) => {
        const interval = setInterval(async () => {
          try {
            operationCount++;
            const userIndex = operationCount % testUsers.length;
            
            // Alternate between different operations
            switch (operationCount % 4) {
              case 0:
                await SessionService.getSessionByToken(testTokens[userIndex]);
                break;
              case 1:
                await SessionService.verifyAuthToken(testTokens[userIndex]);
                break;
              case 2:
                await SessionService.invalidateUserCaches(testUsers[userIndex].id);
                break;
              case 3:
                SessionService.getCacheStats();
                break;
            }
          } catch (error) {
            errorCount++;
          }
        }, operationInterval);

        setTimeout(() => {
          clearInterval(interval);
          resolve();
        }, stressTestDuration);
      });

      await stressTestPromise;

      // Generate cache health report
      const healthReport = SessionService.generateCacheHealthReport();

      // Verify system remained stable under stress
      expect(errorCount).toBeLessThan(operationCount * 0.05); // Less than 5% error rate
      expect(healthReport.status).not.toBe('critical');
      expect(operationCount).toBeGreaterThan(100); // Should have performed many operations

      console.log(`Stress Test Results:
        - Operations performed: ${operationCount}
        - Errors encountered: ${errorCount}
        - Error rate: ${((errorCount / operationCount) * 100).toFixed(2)}%
        - Cache health status: ${healthReport.status}
        - Operations per second: ${(operationCount / (stressTestDuration / 1000)).toFixed(2)}`);
    });
  });
});