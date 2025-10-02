#!/usr/bin/env node

/**
 * Generate Strong Cryptographic Secrets
 * 
 * This script generates secure random secrets for production use.
 * Run this script and copy the output to your .env.production file.
 */

import crypto from 'crypto';

console.log('\n🔐 Generating Strong Cryptographic Secrets\n');
console.log('=' .repeat(80));
console.log('\n⚠️  IMPORTANT: Copy these values to your .env.production file');
console.log('⚠️  NEVER commit .env.production to git!');
console.log('⚠️  Store these secrets in a secure password manager\n');
console.log('=' .repeat(80));

// Generate JWT Secret (128 characters)
const jwtSecret = crypto.randomBytes(64).toString('hex');
console.log('\n# JWT Configuration');
console.log(`JWT_SECRET=${jwtSecret}`);

// Generate JWT Refresh Secret (128 characters, different from JWT_SECRET)
const jwtRefreshSecret = crypto.randomBytes(64).toString('hex');
console.log(`JWT_REFRESH_SECRET=${jwtRefreshSecret}`);

// Generate Session Secret (128 characters)
const sessionSecret = crypto.randomBytes(64).toString('hex');
console.log('\n# Session Configuration');
console.log(`SESSION_SECRET=${sessionSecret}`);

// Generate Cache Invalidation Secret (64 characters)
const cacheSecret = crypto.randomBytes(32).toString('hex');
console.log('\n# Cache Invalidation Security');
console.log(`CACHE_INVALIDATE_SECRET=${cacheSecret}`);

// Generate Redis Password (32 characters base64)
const redisPassword = crypto.randomBytes(32).toString('base64').replace(/[/+=]/g, '').substring(0, 32);
console.log('\n# Redis Configuration');
console.log(`REDIS_PASSWORD=${redisPassword}`);
console.log(`REDIS_URL=redis://:${redisPassword}@redis:6379`);

// Generate Database Password suggestion
const dbPassword = crypto.randomBytes(24).toString('base64').replace(/[/+=]/g, '');
console.log('\n# Database Configuration (example - use your actual DB password)');
console.log(`DB_PASSWORD=${dbPassword}`);

console.log('\n' + '=' .repeat(80));
console.log('\n✅ Secrets generated successfully!');
console.log('\n📋 Next Steps:');
console.log('   1. Copy the secrets above to backendNEx/.env.production');
console.log('   2. Copy REDIS_PASSWORD to docker-compose.prod.yml environment');
console.log('   3. Store these secrets in a secure password manager');
console.log('   4. Run: npm run validate:secrets (to verify)');
console.log('\n' + '=' .repeat(80) + '\n');
