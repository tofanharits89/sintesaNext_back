// Test script to verify password security changes
import { validatePasswordStrength, validatePasswordComprehensive } from './src/utils/password.js';

console.log('Testing Password Security Changes');
console.log('=====================================\n');

// Test common patterns that were previously rejected
const testPasswords = [
  'password123',
  '12345678',
  'qwerty',
  'aaaaaaaa',
  'Password123!',
  'MyPassword123',
  'admin123',
  'useruser123',
  'TestPassword123!',
];

console.log('Testing Pattern Rejection Removal:');
console.log('--------------------------------------');

for (let i = 0; i < testPasswords.length; i++) {
  const password = testPasswords[i];
  console.log(`\n${i + 1}. Testing: "${password}"`);

  // Test basic strength validation
  const strengthCheck = validatePasswordStrength(password);
  console.log(`   Basic validation: ${strengthCheck.isValid ? 'PASS' : 'FAIL'}`);

  if (!strengthCheck.isValid) {
    console.log(`   Errors: ${strengthCheck.errors.join(', ')}`);
  } else {
    console.log(`   Strength score: ${strengthCheck.strength}/100`);
  }
}

console.log('\n\nExpected Results:');
console.log('- All passwords should now pass pattern rejection');
console.log('- Basic requirements still enforced (12+ chars, uppercase, lowercase, number, special char)');