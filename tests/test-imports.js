/**
 * Test imports to identify issues
 */

console.log('Testing imports...');

try {
  console.log('1. Testing Message model...');
  const Message = await import('../src/models/Message.js');
  console.log('✅ Message model imported successfully');
} catch (error) {
  console.error('❌ Message model import failed:', error.message);
}

try {
  console.log('2. Testing rate limiter...');
  const { rateLimiter } = await import('../src/services/rateLimitService.js');
  console.log('✅ Rate limiter imported successfully');
} catch (error) {
  console.error('❌ Rate limiter import failed:', error.message);
}

try {
  console.log('3. Testing messaging controller...');
  const controller = await import('./src/controllers/messagingController.js');
  console.log('✅ Messaging controller imported successfully');
} catch (error) {
  console.error('❌ Messaging controller import failed:', error.message);
}

console.log('Import test completed!');