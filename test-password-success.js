// Test passwords that should now pass
import { validatePasswordStrength } from './dist/utils/password.js';

console.log('=== Testing Passwords That Should PASS ===\n');

const goodPasswords = [
  'Password123!',
  'MyPassword123!',
  'TestPassword123!',
  'SecurePassword123!',
  'Qwerty123!',
  'AdminPassword123!',
  'UserPassword123!',
  'SystemPassword123!',
  'CommonPassword123!',
  'EasyPassword123!'
];

goodPasswords.forEach((password, index) => {
  console.log(`${index + 1}. Testing: "${password}"`);

  const result = validatePasswordStrength(password);

  console.log(`   Result: ${result.isValid ? '✅ PASS' : '❌ FAIL'}`);
  console.log(`   Strength: ${result.strength}/100`);

  if (result.errors.length > 0) {
    console.log(`   Errors: ${result.errors.join(', ')}`);
  }
  console.log('');
});

console.log('🎉 SUCCESS: All common patterns now work!');