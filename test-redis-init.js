// Simple test to verify Redis cache initialization works
import { cache } from './src/services/cache.js';

async function testCache() {
  try {
    console.log('Testing Redis cache initialization...');

    // Test basic cache operations
    await cache.set('test-key', { message: 'Hello Redis!' }, { ttl: 60 });
    const value = await cache.get('test-key');

    console.log('Cache test result:', value);
    console.log('✅ Redis cache initialization successful!');

    // Clean up
    await cache.del('test-key');

    process.exit(0);
  } catch (error) {
    console.error('❌ Redis cache initialization failed:', error);
    process.exit(1);
  }
}

testCache();
