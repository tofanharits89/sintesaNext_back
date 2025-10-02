#!/usr/bin/env node

/**
 * Validate Production Secrets
 * 
 * This script validates that all required secrets are properly configured
 * and meet minimum security requirements.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables from .env.production if it exists
const envPath = path.join(__dirname, '..', '.env.production');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf8');
  envContent.split('\n').forEach(line => {
    const match = line.match(/^([^#][^=]+)=(.*)$/);
    if (match) {
      const key = match[1].trim();
      const value = match[2].trim();
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  });
}

const requiredSecrets = [
  { name: 'JWT_SECRET', minLength: 64, description: 'JWT access token secret' },
  { name: 'JWT_REFRESH_SECRET', minLength: 64, description: 'JWT refresh token secret' },
  { name: 'SESSION_SECRET', minLength: 64, description: 'Session secret' },
  { name: 'CACHE_INVALIDATE_SECRET', minLength: 32, description: 'Cache invalidation secret' },
  { name: 'REDIS_PASSWORD', minLength: 16, description: 'Redis password' }
];

const weakPatterns = [
  'sintesa',
  'your_',
  'change',
  'example',
  'test',
  'demo',
  'password',
  'secret',
  '123',
  'abc',
  'mengmonyet',
  'GENERATE',
  'CHANGE_ME'
];

let hasErrors = false;
let hasWarnings = false;

console.log('\n🔒 Validating Production Secrets\n');
console.log('=' .repeat(80));

for (const secret of requiredSecrets) {
  const value = process.env[secret.name];
  
  console.log(`\n📋 ${secret.name} (${secret.description})`);
  
  if (!value) {
    console.error(`   ❌ NOT SET - ${secret.name} is missing`);
    hasErrors = true;
    continue;
  }
  
  // Check minimum length
  if (value.length < secret.minLength) {
    console.error(`   ❌ TOO SHORT - ${value.length} chars (minimum ${secret.minLength})`);
    hasErrors = true;
    continue;
  }
  
  // Check for weak patterns
  let hasWeakPattern = false;
  for (const pattern of weakPatterns) {
    if (value.toLowerCase().includes(pattern.toLowerCase())) {
      console.error(`   ❌ WEAK PATTERN - Contains "${pattern}"`);
      hasErrors = true;
      hasWeakPattern = true;
      break;
    }
  }
  
  if (hasWeakPattern) {
    continue;
  }
  
  // Check entropy (basic check)
  const uniqueChars = new Set(value).size;
  if (uniqueChars < 16) {
    console.warn(`   ⚠️  LOW ENTROPY - Only ${uniqueChars} unique characters`);
    hasWarnings = true;
  }
  
  console.log(`   ✅ VALID - ${value.length} chars, ${uniqueChars} unique chars`);
}

// Check that JWT_SECRET and JWT_REFRESH_SECRET are different
if (process.env.JWT_SECRET && process.env.JWT_REFRESH_SECRET) {
  if (process.env.JWT_SECRET === process.env.JWT_REFRESH_SECRET) {
    console.error('\n❌ JWT_SECRET and JWT_REFRESH_SECRET must be different!');
    hasErrors = true;
  }
}

// Check production-specific settings
console.log('\n📋 Production Security Settings');

const productionChecks = [
  { name: 'NODE_ENV', expected: 'production', description: 'Environment' },
  { name: 'COOKIE_SECURE', expected: 'true', description: 'Secure cookies' },
  { name: 'HTTPS', expected: 'true', description: 'HTTPS enabled' }
];

for (const check of productionChecks) {
  const value = process.env[check.name];
  if (value === check.expected) {
    console.log(`   ✅ ${check.description}: ${value}`);
  } else {
    console.warn(`   ⚠️  ${check.description}: ${value || 'NOT SET'} (expected: ${check.expected})`);
    hasWarnings = true;
  }
}

console.log('\n' + '=' .repeat(80));

if (hasErrors) {
  console.error('\n🚨 VALIDATION FAILED - Critical security issues detected!');
  console.error('\n📝 To fix:');
  console.error('   1. Run: npm run generate:secrets');
  console.error('   2. Copy the generated secrets to .env.production');
  console.error('   3. Run this validation again\n');
  process.exit(1);
}

if (hasWarnings) {
  console.warn('\n⚠️  VALIDATION PASSED WITH WARNINGS');
  console.warn('   Review the warnings above and consider addressing them.\n');
  process.exit(0);
}

console.log('\n✅ ALL SECRETS VALIDATED SUCCESSFULLY!');
console.log('   Your production secrets meet security requirements.\n');
process.exit(0);
