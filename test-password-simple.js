// Simple test using compiled JavaScript file
import { validatePasswordStrength } from './dist/utils/password.js';

console.log('=== Testing Password Security Changes ===\n');

// Test passwords that would have failed pattern rejection before
const testCases = [
  { password: 'password123', description: 'Common word + numbers' },
  { password: 'qwerty123!', description: 'Keyboard pattern' },
  { password: 'aaaaaaaa', description: 'Repeated characters' },
  { password: 'admin123', description: 'Common admin pattern' },
  { password: 'TestPassword123!', description: 'Test word with requirements' },
];

testCases.forEach((test, index) => {
  console.log(`${index + 1}. Testing: "${test.password}" (${test.description})`);

  const result = validatePasswordStrength(test.password);

  console.log(`   Result: ${result.isValid ? '✅ PASS' : '❌ FAIL'}`);
  console.log(`   Strength: ${result.strength}/100`);

  if (result.errors.length > 0) {
    console.log(`   Errors: ${result.errors.join(', ')}`);
  }
  console.log('');
});

console.log('✅ Expected: Pattern rejection has been REMOVED');
console.log('✅ Expected: Basic requirements still enforced (12+ chars, uppercase, lowercase, numbers, special chars)');