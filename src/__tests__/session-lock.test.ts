/**
 * Session Lock Tests
 * 
 * Tests for session lock functionality and race condition prevention
 */

import { SessionLockManager } from '../../services/sessionLock.js';
import { sessionCache } from '../../services/redisCache.js';
import { User, Session } from '../../models/index.js';
import logger from '../../config/logger.js';

describe('Session Lock', () => {
  let testUserId: number;
  let testSessionId: string;

  beforeAll(async () => {
    // Create test user
    const testUser = await (User as any).create({
      username: 'test_lock_user',
      password: 'hashed_password',
      name: 'Test Lock User',
      role: 'kppn',
      status: 'active',
    });
    testUserId = testUser.id;
  });

  afterAll(async () => {
    // Cleanup test data
    if (testUserId) {
      await (User as any).destroy({ where: { id: testUserId } });
    }
  });

  describe('Basic Lock Operations', () => {
    test('should acquire and release user lock', async () => {
      const lock = SessionLockManager.createUserLock(testUserId);
      
      // Acquire lock
      const acquired = await lock.acquire(5000);
      expect(acquired).toBe(true);
      
      // Check lock info
      const info = lock.getInfo();
      expect(info.resourceId).toBe(`user:${testUserId}`);
      expect(info.lockId).toContain('lock:');
      
      // Release lock
      const released = await lock.release();
      expect(released).toBe(true);
    });

    test('should fail to acquire same lock twice', async () => {
      const lock1 = SessionLockManager.createUserLock(testUserId);
      const lock2 = SessionLockManager.createUserLock(testUserId);
      
      // First lock should acquire
      const acquired1 = await lock1.acquire(5000);
      expect(acquired1).toBe(true);
      
      // Second lock should fail
      const acquired2 = await lock2.acquire(1000);
      expect(acquired2).toBe(false);
      
      // Release first lock
      await lock1.release();
    });

    test('should automatically expire after TTL', async () => {
      const lock = SessionLockManager.createUserLock(testUserId, 1000); // 1 second TTL
      
      // Acquire lock
      const acquired = await lock.acquire();
      expect(acquired).toBe(true);
      
      // Wait for expiration
      await new Promise(resolve => setTimeout(resolve, 1100));
      
      // Lock should no longer be valid
      const isValid = await lock.isValid();
      expect(isValid).toBe(false);
      
      // Should be able to acquire again
      const acquired2 = await lock.acquire();
      expect(acquired2).toBe(true);
      
      await lock.release();
    });
  });

  describe('Lock with Timeout', () => {
    test('should acquire lock within timeout', async () => {
      const lock = SessionLockManager.createUserLock(testUserId);
      
      // Acquire with 5 second timeout
      const acquired = await lock.acquire(5000);
      expect(acquired).toBe(true);
      
      await lock.release();
    });

    test('should fail to acquire lock after timeout', async () => {
      const lock1 = SessionLockManager.createUserLock(testUserId);
      const lock2 = SessionLockManager.createUserLock(testUserId);
      
      // First lock
      await lock1.acquire();
      
      // Second lock with short timeout should fail
      const acquired = await lock2.acquire(500);
      expect(acquired).toBe(false);
      
      await lock1.release();
    });
  });

  describe('Lock Extension', () => {
    test('should extend lock TTL', async () => {
      const lock = SessionLockManager.createUserLock(testUserId, 2000); // 2 seconds
      
      await lock.acquire();
      
      const initialInfo = lock.getInfo();
      expect(initialInfo.ttl).toBe(2000);
      
      // Extend by 3 seconds
      const extended = await lock.extend(3000);
      expect(extended).toBe(true);
      
      const extendedInfo = lock.getInfo();
      expect(extendedInfo.ttl).toBe(5000); // 2 + 3 seconds
      
      await lock.release();
    });
  });

  describe('Lock Manager Convenience Methods', () => {
    test('should execute function with lock', async () => {
      let executionCount = 0;
      
      const result = await SessionLockManager.withLock(
        SessionLockManager.createUserLock(testUserId),
        async () => {
          executionCount++;
          return 'test_result';
        }
      );
      
      expect(result).toBe('test_result');
      expect(executionCount).toBe(1);
    });

    test('should fail if lock cannot be acquired', async () => {
      const lock1 = SessionLockManager.createUserLock(testUserId);
      const lock2 = SessionLockManager.createUserLock(testUserId);
      
      // Acquire first lock
      await lock1.acquire();
      
      // Second lock with timeout should fail
      await expect(
        SessionLockManager.withLockTimeout(
          lock2,
          async () => {
            throw new Error('Should not execute');
          },
          500
        )
      ).rejects.toThrow('Failed to acquire lock');
      
      await lock1.release();
    });
  });

  describe('Concurrent Operations', () => {
    test('should prevent race conditions with concurrent login attempts', async () => {
      const promises = [];
      let successCount = 0;
      
      // Simulate 5 concurrent login attempts
      for (let i = 0; i < 5; i++) {
        promises.push(
          SessionLockManager.withLockTimeout(
            SessionLockManager.createUserLock(testUserId),
            async () => {
              // Simulate login session creation
              await new Promise(resolve => setTimeout(resolve, 100));
              successCount++;
              return `session_${i}`;
            },
            2000
          ).catch(err => err.message)
        );
      }
      
      const results = await Promise.all(promises);
      
      // Only one should succeed due to lock
      const successfulResults = results.filter(r => r !== 'Failed to acquire lock');
      expect(successfulResults.length).toBe(1);
      expect(successCount).toBe(1);
    });
  });

  describe('Force Clear Lock', () => {
    test('should force clear stuck lock', async () => {
      const lock = SessionLockManager.createUserLock(testUserId);
      
      // Acquire lock
      await lock.acquire();
      
      // Force clear without releasing
      const cleared = SessionLockManager.forceClearLock(lock.getInfo().resourceId);
      expect(cleared).toBe(true);
      
      // Should be able to acquire again
      const lock2 = SessionLockManager.createUserLock(testUserId);
      const acquired = await lock2.acquire();
      expect(acquired).toBe(true);
      
      await lock2.release();
    });
  });
});

describe('Session Lock Integration', () => {
  let testUserId: number;
  let testToken: string;

  beforeAll(async () => {
    // Create test user
    const testUser = await (User as any).create({
      username: 'test_integration_user',
      password: 'hashed_password',
      name: 'Test Integration User',
      role: 'kppn',
      status: 'active',
    });
    testUserId = testUser.id;
    
    // Create mock JWT token
    testToken = 'mock.jwt.token';
  });

  afterAll(async () => {
    // Cleanup test data
    if (testUserId) {
      await (User as any).destroy({ where: { id: testUserId } });
    }
    
    // Clear any remaining locks
    await SessionLockManager.forceClearLock(`user:${testUserId}`);
  });

  test('should work with actual Redis operations', async () => {
    const lockKey = `session_lock:user:${testUserId}`;
    
    // Direct Redis operation
    const setResult = await sessionCache.client.set(
      lockKey,
      'test_lock_value',
      'PX',
      5000,
      'NX'
    );
    expect(setResult).toBe('OK');
    
    // Check if lock exists
    const lockValue = await sessionCache.client.get(lockKey);
    expect(lockValue).toBe('test_lock_value');
    
    // Delete lock
    const deleted = await sessionCache.client.del(lockKey);
    expect(deleted).toBe(1);
  });

  test('should validate lock ownership', async () => {
    const lock = SessionLockManager.createUserLock(testUserId);
    
    await lock.acquire();
    
    // Try to validate with wrong lock ID
    const luaScript = `
      if redis.call("GET", KEYS[1]) == ARGV[1] then
        return redis.call("DEL", KEYS[1])
      else
        return 0
      end
    `;
    
    const result = await sessionCache.client.eval(
      luaScript,
      1,
      `session_lock:user:${testUserId}`,
      'wrong_lock_id'
    );
    
    // Should not delete because wrong lock ID
    expect(result).toBe(0);
    
    // Valid release should work
    const released = await lock.release();
    expect(released).toBe(true);
  });
});