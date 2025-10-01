// Quick diagnostic to test cookie configuration
import dotenv from 'dotenv';
dotenv.config();

console.log('='.repeat(60));
console.log('COOKIE CONFIGURATION DIAGNOSTIC');
console.log('='.repeat(60));

console.log('\n📋 Environment Variables:');
console.log('NODE_ENV:', process.env.NODE_ENV);
console.log('COOKIE_SECURE:', process.env.COOKIE_SECURE);
console.log('COOKIE_SAME_SITE:', process.env.COOKIE_SAME_SITE);
console.log('FRONTEND_URL:', process.env.FRONTEND_URL);

// Simulate cookie config logic
const isProduction = process.env.NODE_ENV === "production";
const cookieSecure = process.env.COOKIE_SECURE === "true" ? true : 
                     process.env.COOKIE_SECURE === "false" ? false : 
                     false;
const cookieSameSite = process.env.COOKIE_SAME_SITE || "lax";

console.log('\n🔍 Computed Cookie Settings:');
console.log('secure:', cookieSecure);
console.log('sameSite:', cookieSameSite);
console.log('httpOnly:', true);
console.log('path: /');

console.log('\n✅ Validation:');
const isHTTP = process.env.FRONTEND_URL && process.env.FRONTEND_URL.startsWith('http://');
console.log('Running on HTTP:', isHTTP ? 'YES' : 'NO');

if (isHTTP && cookieSecure) {
  console.log('❌ ERROR: Cookies have secure=true but running on HTTP!');
  console.log('   Browsers will REJECT these cookies!');
} else if (isHTTP && !cookieSecure) {
  console.log('✅ OK: Cookies have secure=false for HTTP connection');
} else if (!isHTTP && cookieSecure) {
  console.log('✅ OK: Cookies have secure=true for HTTPS connection');
} else {
  console.log('⚠️  WARNING: HTTPS with secure=false');
}

console.log('\n' + '='.repeat(60));
