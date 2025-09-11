import fetch from 'node-fetch';

async function testConversationsAPI() {
  try {
    console.log('🧪 Testing conversations API...');
    
    // Test the conversations endpoint
    const response = await fetch('http://localhost:88/api/v1/messaging/conversations', {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        // Note: In a real test, you'd need proper authentication headers
        // For now, this will test if the endpoint is accessible
      }
    });
    
    console.log('📡 Response status:', response.status);
    
    if (response.status === 401) {
      console.log('🔐 Authentication required (expected for protected endpoint)');
      console.log('✅ Endpoint is accessible and responding correctly');
      return;
    }
    
    const data = await response.json();
    console.log('📊 Response data:', JSON.stringify(data, null, 2));
    
    if (data.success && data.data && data.data.conversations) {
      const conversations = data.data.conversations;
      console.log(`📝 Found ${conversations.length} conversations`);
      
      conversations.forEach((conv, index) => {
        console.log(`\n🔍 Conversation ${index + 1}:`);
        console.log(`  ID: ${conv.id}`);
        console.log(`  Last Message: ${conv.lastMessage ? 'Present' : 'NULL'}`);
        console.log(`  Last Message At: ${conv.lastMessageAt || 'NULL'}`);
        
        if (conv.lastMessage) {
          console.log(`  Message Content: "${conv.lastMessage.content}"`);
          console.log(`  Message Timestamp: ${conv.lastMessage.timestamp}`);
        }
      });
      
      const hasNullLastMessage = conversations.some(c => !c.lastMessage);
      const hasNullLastMessageAt = conversations.some(c => !c.lastMessageAt);
      
      if (!hasNullLastMessage && !hasNullLastMessageAt) {
        console.log('\n🎉 SUCCESS: All conversations have proper lastMessage and lastMessageAt!');
      } else {
        console.log('\n❌ ISSUE: Some conversations still have null lastMessage or lastMessageAt');
      }
    }
    
  } catch (error) {
    console.error('❌ Error testing API:', error.message);
  }
}

testConversationsAPI();