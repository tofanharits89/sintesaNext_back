#!/usr/bin/env node
/**
 * Generate cryptographically secure secrets for production
 * Usage: node scripts/generate-secrets.js
 */

import crypto from 'crypto';

console.log('\n🔐 Generating Secure Secrets for Production\n');
console.log('=' .repeat(60));

const secrets = {
  'JWT_SECRET': crypto.randomBytes(64).toString('hex'),
  'JWT_REFRESH_SECRET': crypto.randomBytes(64).toString('hex'),
  'SESSION_SECRET': crypto.randomBytes(64).toString('hex'),
  'CACHE_INVALIDATE_SECRET': crypto.randomBytes(64).toString('hex'),
  'REDIS_PASSWORD': crypto.randomBytes(32).toString('base64').replace(/[^a-zA-Z0-9]/g, '').substring(0, 32),
};

console.log('\n📋 Copy these values to your .env.production file:\n');

for (const [key, value] of Object.entries(secrets)) {
  console.log(`${key}=${value}`);
}

console.log('\n' + '='.repeat(60));
console.log('\n⚠️  SECURITY REMINDERS:');
console.log('   1. Never commit .env.production to git');
console.log('   2. Store these secrets in a secure password manager');
console.log('   3. Use different secrets for each environment');
console.log('   4. Rotate secrets regularly (every 90 days)');
console.log('   5. Update Redis password in docker-compose.yml');
console.log('\n');
