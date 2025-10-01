/**
 * Quick test to verify cookie configuration is correct
 * Run: node test-cookie-config.js
 */

// Load environment variables
require('dotenv').config();

console.log('='.repeat(60));
console.log('COOKIE CONFIGURATION TEST');
console.log('='.repeat(60));

console.log('\n📋 Environment Variables:');
console.log('NODE_ENV:', process.env.NODE_ENV);
console.log('COOKIE_SECURE:', process.env.COOKIE_SECURE);
console.log('COOKIE_SAME_SITE:', process.env.COOKIE_SAME_SITE);
console.log('COOKIE_DOMAIN:', process.env.COOKIE_DOMAIN || 'not set');
console.log('FRONTEND_URL:', process.env.FRONTEND_URL);

console.log('\n🔍 Analysis:');

// Check if running on HTTP
const isHTTP = process.env.FRONTEND_URL && process.env.FRONTEND_URL.startsWith('http://');
console.log('Running on HTTP:', isHTTP ? 'YES ⚠️' : 'NO');

// Check cookie secure setting
const cookieSecure = process.env.COOKIE_SECURE === 'true';
console.log('Cookies secure flag:', cookieSecure ? 'true' : 'false');

console.log('\n✅ Validation:');

if (isHTTP && cookieSecure) {
  console.log('❌ ERROR: You are running on HTTP but cookies have secure=true');
  console.log('   This will cause cookies to be ignored by browsers!');
  console.log('   Solution: Set COOKIE_SECURE=false in your .env file');
  process.exit(1);
} else if (isHTTP && !cookieSecure) {
  console.log('✅ CORRECT: Running on HTTP with secure=false');
  console.log('   Cookies will work properly');
} else if (!isHTTP && cookieSecure) {
  console.log('✅ CORRECT: Running on HTTPS with secure=true');
  console.log('   Cookies are secure');
} else {
  console.log('⚠️  WARNING: Running on HTTPS but secure=false');
  console.log('   Consider setting COOKIE_SECURE=true for production');
}

console.log('\n📊 Expected Cookie Attributes:');
const sameSite = process.env.COOKIE_SAME_SITE || (process.env.NODE_ENV === 'production' ? 'strict' : 'lax');
console.log('  secure:', cookieSecure);
console.log('  sameSite:', sameSite);
console.log('  httpOnly: true (for auth cookies)');
console.log('  path: /');
console.log('  domain:', process.env.COOKIE_DOMAIN || 'current domain');

console.log('\n🎯 Action Items:');
if (isHTTP && !cookieSecure) {
  console.log('✅ Configuration looks good!');
  console.log('✅ Restart your backend server to apply changes');
  console.log('✅ Clear browser cookies and cache');
  console.log('✅ Test login/logout flow');
} else if (isHTTP && cookieSecure) {
  console.log('❌ Add to your .env file:');
  console.log('   COOKIE_SECURE=false');
  console.log('   COOKIE_SAME_SITE=lax');
} else {
  console.log('✅ Configuration appears valid');
}

console.log('\n' + '='.repeat(60));
console.log('Test complete!');
console.log('='.repeat(60) + '\n');
