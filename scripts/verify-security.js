#!/usr/bin/env node
/**
 * Security Verification Script
 * Checks that all security measures are properly configured
 * 
 * Usage: node scripts/verify-security.js
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

console.log('\n🔒 Security Configuration Verification\n');
console.log('='.repeat(60));

let passed = 0;
let failed = 0;
let warnings = 0;

function check(name, condition, errorMsg, isWarning = false) {
  if (condition) {
    console.log(`✅ ${name}`);
    passed++;
  } else {
    if (isWarning) {
      console.log(`⚠️  ${name}: ${errorMsg}`);
      warnings++;
    } else {
      console.log(`❌ ${name}: ${errorMsg}`);
      failed++;
    }
  }
}

// Check 1: .env.production exists
const envProdPath = path.join(rootDir, '.env.production');
const envProdExists = fs.existsSync(envProdPath);
check(
  '.env.production exists',
  envProdExists,
  'File not found. Run: cp .env.production.template .env.production'
);

// Check 2: .env.production has secure secrets
if (envProdExists) {
  const envContent = fs.readFileSync(envProdPath, 'utf8');
  
  // Check JWT_SECRET length
  const jwtSecretMatch = envContent.match(/JWT_SECRET=([^\n\r]+)/);
  const jwtSecret = jwtSecretMatch ? jwtSecretMatch[1].trim() : '';
  check(
    'JWT_SECRET is strong (128+ chars)',
    jwtSecret.length >= 128,
    `Current length: ${jwtSecret.length}. Should be 128+`
  );
  
  // Check JWT_REFRESH_SECRET length
  const jwtRefreshMatch = envContent.match(/JWT_REFRESH_SECRET=([^\n\r]+)/);
  const jwtRefresh = jwtRefreshMatch ? jwtRefreshMatch[1].trim() : '';
  check(
    'JWT_REFRESH_SECRET is strong (128+ chars)',
    jwtRefresh.length >= 128,
    `Current length: ${jwtRefresh.length}. Should be 128+`
  );
  
  // Check SESSION_SECRET length
  const sessionSecretMatch = envContent.match(/SESSION_SECRET=([^\n\r]+)/);
  const sessionSecret = sessionSecretMatch ? sessionSecretMatch[1].trim() : '';
  check(
    'SESSION_SECRET is strong (128+ chars)',
    sessionSecret.length >= 128,
    `Current length: ${sessionSecret.length}. Should be 128+`
  );
  
  // Check Redis password is not default
  const redisPassMatch = envContent.match(/REDIS_PASSWORD=([^\n\r]+)/);
  const redisPass = redisPassMatch ? redisPassMatch[1].trim() : '';
  check(
    'REDIS_PASSWORD changed from default',
    redisPass !== 'defaultpassword' && redisPass.length > 0,
    'Still using default password or empty'
  );
  
  // Check COOKIE_SECURE for production
  const cookieSecureMatch = envContent.match(/COOKIE_SECURE=([^\n\r]+)/);
  const cookieSecure = cookieSecureMatch ? cookieSecureMatch[1].trim() : '';
  check(
    'COOKIE_SECURE=true (for HTTPS)',
    cookieSecure === 'true',
    'Should be "true" for production with HTTPS',
    true // Warning only
  );
  
  // Check HTTPS setting
  const httpsMatch = envContent.match(/HTTPS=([^\n\r]+)/);
  const https = httpsMatch ? httpsMatch[1].trim() : '';
  check(
    'HTTPS=true (for production)',
    https === 'true',
    'Should be "true" for production',
    true // Warning only
  );
  
  // Check CORS is configured
  const corsMatch = envContent.match(/CORS_ALLOWLIST=([^\n\r]+)/);
  const cors = corsMatch ? corsMatch[1].trim() : '';
  check(
    'CORS_ALLOWLIST configured',
    cors.length > 0 && !cors.includes('localhost'),
    'Should contain production domain(s) only',
    true // Warning only
  );
}

// Check 3: .env files not tracked in git
console.log('\n' + '='.repeat(60));
console.log('Git Tracking Verification\n');

const gitIgnorePath = path.join(rootDir, '.gitignore');
if (fs.existsSync(gitIgnorePath)) {
  const gitIgnoreContent = fs.readFileSync(gitIgnorePath, 'utf8');
  check(
    '.gitignore protects .env files',
    gitIgnoreContent.includes('.env') && gitIgnoreContent.includes('.env.*'),
    '.gitignore should include .env patterns'
  );
}

// Check 4: Docker compose has secure Redis password
console.log('\n' + '='.repeat(60));
console.log('Docker Configuration Verification\n');

const dockerComposePath = path.join(rootDir, '..', 'docker-compose.yml');
if (fs.existsSync(dockerComposePath)) {
  const dockerContent = fs.readFileSync(dockerComposePath, 'utf8');
  check(
    'docker-compose.yml Redis password changed',
    !dockerContent.includes('requirepass defaultpassword'),
    'Redis still using default password'
  );
}

const dockerComposeProdPath = path.join(rootDir, '..', 'docker-compose.prod.yml');
if (fs.existsSync(dockerComposeProdPath)) {
  const dockerProdContent = fs.readFileSync(dockerComposeProdPath, 'utf8');
  check(
    'docker-compose.prod.yml Redis password changed',
    !dockerProdContent.includes('requirepass defaultpassword'),
    'Redis still using default password'
  );
}

// Summary
console.log('\n' + '='.repeat(60));
console.log('Summary\n');
console.log(`✅ Passed: ${passed}`);
console.log(`❌ Failed: ${failed}`);
console.log(`⚠️  Warnings: ${warnings}`);

if (failed === 0 && warnings === 0) {
  console.log('\n🎉 All security checks passed! Ready for production.');
} else if (failed === 0) {
  console.log('\n⚠️  All critical checks passed, but review warnings before production.');
} else {
  console.log('\n❌ Some critical checks failed. Fix these before deploying to production.');
}

console.log('\n' + '='.repeat(60));
console.log('\nNext Steps:');
console.log('1. Review PRODUCTION_DEPLOYMENT_CHECKLIST.md');
console.log('2. Set up HTTPS (see ENABLE_HTTPS_GUIDE.md)');
console.log('3. Restrict Google Maps API key');
console.log('4. Configure monitoring and backups');
console.log('\n');

process.exit(failed > 0 ? 1 : 0);
