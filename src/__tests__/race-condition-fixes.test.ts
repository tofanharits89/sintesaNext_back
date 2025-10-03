/**
 * Integration Tests for Race Condition Fixes
 * 
 * Tests the distributed locking, token versioning, and improved logout
 */

import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import { getDistributedLockService } from '../services/distributedLock';
import { getTokenVersioningService } from '../services/tokenVersioning';
import Redis from 'ioredis';

describe('Race Condition Fixes', () => {
  let redis: Redis;

  beforeAll(async () => {
    // Create Redis instance for testing
    redis = new Redis({
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379'),
      password: process.env.REDIS_PASSWORD,
      db: parseInt(process.env.REDIS_DB || '0'),
    });
    
    // Ensure services are initialized
    const { initializeServices } = await import('../services/initServices');
    await initializeServices(redis);
  });

  afterAll(async () => {
    // Cleanup
    if (redis) {
      await redis.quit();
    }
  });

  describe('Distributed Lock Service', () => {
    it('should acquire and release a lock', async () => {
      const lockService = getDistributedLockService();
      const resource = 'test:lock:1';

      const lockValue = await lockService.acquire(resource);
      expect(lockValue).toBeTruthy();

      const released = await lockService.release(resource, lockValue!);
      expect(released).toBe(true);
    });

    it('should prevent concurrent lock acquisition', async () => {
      const lockService = getDistributedLockService();
      const resource = 'test:lock:2';

      const lock1 = await lockService.acquire(resource);
      expect(lock1).toBeTruthy();

      // Try to acquire same lock (should fail)
      const lock2 = await lockService.acquire(resource, { retryCount: 0 });
      expect(lock2).toBeNull();

      // Release first lock
      await lockService.release(resource, lock1!);

      // Now should be able to acquire
      const lock3 = await lockService.acquire(resource);
      expect(lock3).toBeTruthy();
      await lockService.release(resource, lock3!);
    });

    it('should execute function with lock', async () => {
      const lockService = getDistributedLockService();
      const resource = 'test:lock:3';
      let executed = false;

      await lockService.withLock(resource, async () => {
        executed = true;
      });

      expect(executed).toBe(true);
    });

    it('should extend lock TTL', async () => {
      const lockService = getDistributedLockService();
      const resource = 'test:lock:4';

      const lockValue = await lockService.acquire(resource, { ttl: 1000 });
      expect(lockValue).toBeTruthy();

      const extended = await lockService.extend(resource, lockValue!, 2000);
      expect(extended).toBe(true);

      await lockService.release(resource, lockValue!);
    });

    it('should check if resource is locked', async () => {
      const lockService = getDistributedLockService();
      const resource = 'test:lock:5';

      const isLockedBefore = await lockService.isLocked(resource);
      expect(isLockedBefore).toBe(false);

      const lockValue = await lockService.acquire(resource);
      
      const isLockedDuring = await lockService.isLocked(resource);
      expect(isLockedDuring).toBe(true);

      await lockService.release(resource, lockValue!);

      const isLockedAfter = await lockService.isLocked(resource);
      expect(isLockedAfter).toBe(false);
    });
  });

  describe('Token Versioning Service', () => {
    it('should get and increment version', async () => {
      const versioningService = getTokenVersioningService();
      const userId = 'test-user-1';

      const v1 = await versioningService.getCurrentVersion(userId);
      expect(v1).toBe(1);

      const v2 = await versioningService.incrementVersion(userId, 'TEST');
      expect(v2).toBe(2);

      const v3 = await versioningService.getCurrentVersion(userId);
      expect(v3).toBe(2);
    });

    it('should invalidate old token versions', async () => {
      const versioningService = getTokenVersioningService();
      const userId = 'test-user-2';

      const v1 = await versioningService.getCurrentVersion(userId);
      
      // Increment version (simulates logout)
      await versioningService.incrementVersion(userId, 'LOGOUT');

      // Old version should be invalid
      const isValid = await versioningService.validateVersion(userId, v1);
      expect(isValid).toBe(false);

      // New version should be valid
      const v2 = await versioningService.getCurrentVersion(userId);
      const isValidNew = await versioningService.validateVersion(userId, v2);
      expect(isValidNew).toBe(true);
    });

    it('should track version history', async () => {
      const versioningService = getTokenVersioningService();
      const userId = 'test-user-3';

      await versioningService.incrementVersion(userId, 'LOGIN');
      await versioningService.incrementVersion(userId, 'LOGOUT');
      await versioningService.incrementVersion(userId, 'LOGIN');

      const history = await versioningService.getVersionHistory(userId);
      expect(history.length).toBeGreaterThan(0);
      expect(history[0].reason).toBe('LOGIN');
    });

    it('should reset version', async () => {
      const versioningService = getTokenVersioningService();
      const userId = 'test-user-4';

      await versioningService.incrementVersion(userId, 'TEST');
      await versioningService.incrementVersion(userId, 'TEST');
      
      const vBefore = await versioningService.getCurrentVersion(userId);
      expect(vBefore).toBeGreaterThan(1);

      await versioningService.resetVersion(userId, 'RESET');
      
      const vAfter = await versioningService.getCurrentVersion(userId);
      expect(vAfter).toBe(1);
    });

    it('should handle bulk version increments', async () => {
      const versioningService = getTokenVersioningService();
      const userIds = ['bulk-1', 'bulk-2', 'bulk-3'];

      const results = await versioningService.bulkIncrementVersions(userIds, 'BULK_LOGOUT');
      
      expect(results.size).toBe(3);
      for (const userId of userIds) {
        expect(results.get(userId)).toBeGreaterThan(0);
      }
    });

    it('should get statistics', async () => {
      const versioningService = getTokenVersioningService();
      
      const stats = await versioningService.getStats();
      
      expect(stats).toHaveProperty('totalVersionedUsers');
      expect(stats).toHaveProperty('averageVersion');
      expect(typeof stats.totalVersionedUsers).toBe('number');
      expect(typeof stats.averageVersion).toBe('number');
    });
  });

  describe('Integration Tests', () => {
    it('should handle concurrent logout attempts with locking', async () => {
      const lockService = getDistributedLockService();
      const userId = 'concurrent-test-1';
      const resource = `logout:user:${userId}`;

      // Simulate concurrent logout attempts
      const attempts = Array(5).fill(null).map(async (_, index) => {
        try {
          const lockValue = await lockService.acquire(resource, {
            ttl: 1000,
            retryCount: 1,
            retryDelay: 50,
          });

          if (lockValue) {
            // Simulate logout operation
            await new Promise(resolve => setTimeout(resolve, 100));
            await lockService.release(resource, lockValue);
            return { success: true, index };
          }
          return { success: false, index };
        } catch (error) {
          return { success: false, index, error };
        }
      });

      const results = await Promise.all(attempts);
      const successful = results.filter(r => r.success);

      // At least one should succeed
      expect(successful.length).toBeGreaterThan(0);
      // Not all should succeed simultaneously (due to locking)
      expect(successful.length).toBeLessThan(5);
    });

    it('should invalidate all tokens on version increment', async () => {
      const versioningService = getTokenVersioningService();
      const userId = 'integration-test-1';

      // Get initial version
      const v1 = await versioningService.getCurrentVersion(userId);

      // Simulate multiple tokens with same version
      const tokens = [
        { userId, version: v1, id: 'token-1' },
        { userId, version: v1, id: 'token-2' },
        { userId, version: v1, id: 'token-3' },
      ];

      // All should be valid initially
      for (const token of tokens) {
        const isValid = await versioningService.validateVersion(userId, token.version);
        expect(isValid).toBe(true);
      }

      // Increment version (simulates logout)
      await versioningService.incrementVersion(userId, 'LOGOUT_ALL');

      // All old tokens should now be invalid
      for (const token of tokens) {
        const isValid = await versioningService.validateVersion(userId, token.version);
        expect(isValid).toBe(false);
      }
    });
  });
});
