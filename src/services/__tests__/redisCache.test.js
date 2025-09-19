import { jest, describe, it, expect } from '@jest/globals';

// Mock ioredis to avoid real connections
await jest.unstable_mockModule('ioredis', () => ({
  default: jest.fn().mockImplementation(() => ({
    connect: jest.fn().mockResolvedValue(undefined),
    on: jest.fn(),
    setex: jest.fn().mockResolvedValue('OK'),
    set: jest.fn().mockResolvedValue('OK'),
    get: jest.fn().mockResolvedValue(null),
    del: jest.fn().mockResolvedValue(1),
    keys: jest.fn().mockResolvedValue([]),
    flushall: jest.fn().mockResolvedValue('OK'),
    quit: jest.fn().mockResolvedValue('OK'),
    exists: jest.fn().mockResolvedValue(0),
    info: jest.fn().mockResolvedValue('used_memory:0'),
    dbsize: jest.fn().mockResolvedValue(0),
    ttl: jest.fn().mockResolvedValue(-1),
    expire: jest.fn().mockResolvedValue(1),
  })),
}));

// Silence logger
await jest.unstable_mockModule('../../config/logger.js', () => ({
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

const { default: RedisCache } = await import('../redisCache.js');

describe('RedisCache (fallback) basic operations', () => {
  it('sets, gets, and flushes values using fallback cache', async () => {
    const cache = new RedisCache({ enableCompression: false });
    const key = 'test:key';
    const value = { a: 1 };

    await cache.set(key, value, 10);
    const got = await cache.get(key);
    expect(got).toEqual(value);

    await cache.flushAll();
    const after = await cache.get(key);
    expect(after).toBeNull();
  });
});