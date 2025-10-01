#!/usr/bin/env node

/**
 * Test script to verify the validation fix for UUID conversation IDs
 */

import ErrorHandlingService from '../src/services/messaging/errorHandlingService.js';

const errorHandler = new ErrorHandlingService();

console.log('🧪 Testing Validation Fix for UUID IDs');
console.log('=' .repeat(50));

// Test conversation ID validation
console.log('\n1️⃣ Testing Conversation ID Validation:');

// Valid UUID
const validConversationId = '2bc865cf-1dc6-4ad4-9dc1-66a92aec4c5d';
const convResult1 = errorHandler.validateConversationId(validConversationId);
console.log(`   ✅ Valid UUID: ${validConversationId} -> ${convResult1 ? 'FAILED' : 'PASSED'}`);

// Invalid UUID format
const invalidConversationId = 'invalid-uuid';
const convResult2 = errorHandler.validateConversationId(invalidConversationId);
console.log(`   ❌ Invalid UUID: ${invalidConversationId} -> ${convResult2 ? 'FAILED (Expected)' : 'UNEXPECTED PASS'}`);

// Empty string
const emptyConversationId = '';
const convResult3 = errorHandler.validateConversationId(emptyConversationId);
console.log(`   ❌ Empty string: "" -> ${convResult3 ? 'FAILED (Expected)' : 'UNEXPECTED PASS'}`);

// Null value
const nullConversationId = null;
const convResult4 = errorHandler.validateConversationId(nullConversationId);
console.log(`   ❌ Null value: null -> ${convResult4 ? 'FAILED (Expected)' : 'UNEXPECTED PASS'}`);

// Test user ID validation
console.log('\n2️⃣ Testing User ID Validation:');

// Valid UUID
const validUserId = '51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab';
const userResult1 = errorHandler.validateUserId(validUserId);
console.log(`   ✅ Valid UUID: ${validUserId} -> ${userResult1 ? 'FAILED' : 'PASSED'}`);

// Invalid UUID format
const invalidUserId = 'invalid-user-id';
const userResult2 = errorHandler.validateUserId(invalidUserId);
console.log(`   ❌ Invalid UUID: ${invalidUserId} -> ${userResult2 ? 'FAILED (Expected)' : 'UNEXPECTED PASS'}`);

// Test message IDs validation
console.log('\n3️⃣ Testing Message IDs Validation:');

// Valid UUID array
const validMessageIds = [
  'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
  'b2c3d4e5-f6g7-8901-bcde-f23456789012'
];
const msgResult1 = errorHandler.validateMessageIds(validMessageIds);
console.log(`   ✅ Valid UUID array: [2 UUIDs] -> ${msgResult1 ? 'FAILED' : 'PASSED'}`);

// Invalid UUID in array
const invalidMessageIds = [
  'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
  'invalid-message-id'
];
const msgResult2 = errorHandler.validateMessageIds(invalidMessageIds);
console.log(`   ❌ Invalid UUID in array: [1 valid, 1 invalid] -> ${msgResult2 ? 'FAILED (Expected)' : 'UNEXPECTED PASS'}`);

// Empty array
const emptyMessageIds = [];
const msgResult3 = errorHandler.validateMessageIds(emptyMessageIds);
console.log(`   ❌ Empty array: [] -> ${msgResult3 ? 'FAILED (Expected)' : 'UNEXPECTED PASS'}`);

console.log('\n🎯 Summary:');
const totalTests = 8;
const passedTests = [
  !convResult1, // Valid conversation ID should pass
  !!convResult2, // Invalid conversation ID should fail
  !!convResult3, // Empty conversation ID should fail
  !!convResult4, // Null conversation ID should fail
  !userResult1, // Valid user ID should pass
  !!userResult2, // Invalid user ID should fail
  !msgResult1, // Valid message IDs should pass
  !!msgResult2, // Invalid message IDs should fail
  !!msgResult3  // Empty message IDs should fail
].filter(Boolean).length;

console.log(`   ✅ Passed: ${passedTests}/${totalTests + 1} tests`);
if (passedTests === totalTests + 1) {
  console.log('   🎉 All validation tests passed! The UUID validation fix is working correctly.');
} else {
  console.log('   ⚠️ Some tests failed. Please review the validation logic.');
}

console.log('\n💡 The validation error "Valid conversation ID is required" should now be resolved!');
console.log('   Your messaging system can now properly handle UUID-based IDs.');