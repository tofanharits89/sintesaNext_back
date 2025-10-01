/**
 * Test script to verify Phase 1 implementation
 */

import dotenv from 'dotenv';
import { rateLimiter } from '../src/services/rateLimitService.js';

// Load environment variables
dotenv.config();

async function testSetup() {
  console.log('🧪 Testing Phase 1 Implementation...\n');

  // Test 1: Redis Connection
  console.log('1️⃣ Testing Redis Connection...');
  try {
    await rateLimiter.redis.ping();
    console.log('✅ Redis connection successful');
  } catch (error) {
    console.error('❌ Redis connection failed:', error.message);
    return;
  }

  // Test 2: Rate Limiting
  console.log('\n2️⃣ Testing Rate Limiting...');
  try {
    const testUserId = 'test-user-123';
    
    // Test message rate limit
    const rateLimit1 = await rateLimiter.checkMessageRateLimit(testUserId);
    console.log('✅ Message rate limit check:', rateLimit1);
    
    // Test typing rate limit
    const rateLimit2 = await rateLimiter.checkTypingRateLimit(testUserId);
    console.log('✅ Typing rate limit check:', rateLimit2);
    
    // Test user status
    const status = await rateLimiter.getUserStatus(testUserId);
    console.log('✅ User status:', status);
    
  } catch (error) {
    console.error('❌ Rate limiting test failed:', error.message);
  }

  // Test 3: Spam Detection
  console.log('\n3️⃣ Testing Spam Detection...');
  try {
    const testUserId = 'test-user-456';
    
    // Test normal message
    const spam1 = await rateLimiter.checkSpam(testUserId, 'Hello, this is a normal message');
    console.log('✅ Normal message spam check:', spam1);
    
    // Test duplicate message
    const spam2 = await rateLimiter.checkSpam(testUserId, 'Hello, this is a normal message');
    console.log('✅ Duplicate message spam check:', spam2);
    
    // Test long message
    const longMessage = 'A'.repeat(2500);
    const spam3 = await rateLimiter.checkSpam(testUserId, longMessage);
    console.log('✅ Long message spam check:', spam3);
    
  } catch (error) {
    console.error('❌ Spam detection test failed:', error.message);
  }

  // Test 4: Database Schema
  console.log('\n4️⃣ Testing Database Schema...');
  try {
    const mysql = await import('mysql2/promise');
    const connection = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: process.env.DB_PORT || 3399,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'v3_next'
    });

    // Check if new columns exist
    const [columns] = await connection.execute(`
      SHOW COLUMNS FROM messages LIKE 'sequence'
    `);
    
    if (columns.length > 0) {
      console.log('✅ Sequence column exists');
    } else {
      console.log('❌ Sequence column missing');
    }

    const [hashColumns] = await connection.execute(`
      SHOW COLUMNS FROM messages LIKE 'message_hash'
    `);
    
    if (hashColumns.length > 0) {
      console.log('✅ Message hash column exists');
    } else {
      console.log('❌ Message hash column missing');
    }

    // Check indexes
    const [indexes] = await connection.execute(`
      SHOW INDEX FROM messages WHERE Key_name = 'idx_messages_conv_sequence'
    `);
    
    if (indexes.length > 0) {
      console.log('✅ Sequence index exists');
    } else {
      console.log('❌ Sequence index missing');
    }

    await connection.end();
    
  } catch (error) {
    console.error('❌ Database schema test failed:', error.message);
  }

  // Test 5: Environment Variables
  console.log('\n5️⃣ Testing Environment Variables...');
  const requiredEnvVars = [
    'REDIS_URL',
    'MESSAGING_SLOW_MS',
    'RATE_LIMIT_MESSAGES_PER_MINUTE',
    'SPAM_DETECTION_ENABLED'
  ];

  for (const envVar of requiredEnvVars) {
    if (process.env[envVar]) {
      console.log(`✅ ${envVar}: ${process.env[envVar]}`);
    } else {
      console.log(`❌ ${envVar}: Missing`);
    }
  }

  console.log('\n🎉 Phase 1 setup test completed!');
  console.log('\n📋 Next Steps:');
  console.log('1. Start your backend server: npm run dev');
  console.log('2. Test message sending with rate limiting');
  console.log('3. Monitor Redis for rate limit data: docker exec redis-messaging redis-cli monitor');
  console.log('4. Check logs for any errors');

  process.exit(0);
}

// Handle cleanup
process.on('SIGINT', async () => {
  console.log('\n🧹 Cleaning up...');
  try {
    await rateLimiter.redis.disconnect();
  } catch (error) {
    // Ignore cleanup errors
  }
  process.exit(0);
});

// Run tests
testSetup().catch(console.error);