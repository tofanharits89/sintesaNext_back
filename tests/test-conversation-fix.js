const { Conversation } = require('../src/models/index.js');

async function testConversationCreation() {
  try {
    console.log('Testing conversation creation with null values...');
    
    // This should fail with our validation
    try {
      const conversation = await Conversation.create({
        participant1_id: null,
        participant2_id: 'some-user-id',
      });
      console.log('ERROR: Should have failed with null participant1_id');
    } catch (error) {
      console.log('✓ Correctly caught null participant1_id:', error.message);
    }

    // This should also fail
    try {
      const conversation = await Conversation.create({
        participant1_id: 'some-user-id',
        participant2_id: null,
      });
      console.log('ERROR: Should have failed with null participant2_id');
    } catch (error) {
      console.log('✓ Correctly caught null participant2_id:', error.message);
    }

    console.log('Test completed successfully!');
  } catch (error) {
    console.error('Test failed:', error);
  }
}

testConversationCreation();