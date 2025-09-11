# Phase 1 Implementation Setup Guide

## Overview
This guide will help you implement Phase 1 improvements to your message system, including message persistence, ordering, enhanced rate limiting, and error recovery.

## Prerequisites

1. **Redis Server**: Required for rate limiting and distributed state management
   ```bash
   # Install Redis (Ubuntu/Debian)
   sudo apt update
   sudo apt install redis-server
   
   # Start Redis
   sudo systemctl start redis-server
   sudo systemctl enable redis-server
   
   # Test Redis connection
   redis-cli ping
   # Should return: PONG
   ```

2. **Node.js Dependencies**: Install new dependencies
   ```bash
   cd backendNEx
   npm install ioredis
   ```

## Database Migration

1. **Run the migration** to add new message fields:
   ```bash
   cd backendNEx
   npx sequelize-cli db:migrate --migrations-path src/migrations
   ```

2. **Verify migration** by checking your database:
   ```sql
   DESCRIBE messages;
   -- Should show new columns: sequence, message_hash, client_timestamp
   
   SHOW INDEX FROM messages;
   -- Should show new indexes: idx_messages_conv_sequence, idx_messages_hash
   ```

## Environment Configuration

1. **Update your .env file** with Redis and rate limiting settings:
   ```env
   # Add to your existing .env file
   REDIS_URL=redis://localhost:6379
   MESSAGING_SLOW_MS=300
   RATE_LIMIT_MESSAGES_PER_MINUTE=30
   RATE_LIMIT_TYPING_PER_10_SECONDS=100
   SPAM_DETECTION_ENABLED=true
   ```

## Frontend Setup

1. **Initialize message queue** in your main app component:
   ```typescript
   // In your main App.tsx or layout component
   import { useMessageQueue } from '@/hooks/useMessageQueue';
   
   function App() {
     useMessageQueue(); // Initialize message queue
     
     return (
       // Your app content
     );
   }
   ```

2. **Update your messaging hook** to use the persistent queue:
   ```typescript
   // In your messaging hook
   import { messageQueue } from '@/services/messageQueue';
   
   const sendMessage = async (content: string, recipientId?: string, options?: any) => {
     const tempId = `temp-msg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
     const clientTimestamp = new Date();
     
     // Queue message for reliable delivery
     await messageQueue.queueMessage({
       id: tempId,
       conversationId: activeConversationId || 'temp',
       content,
       recipientId,
       tempId,
       clientTimestamp
     });
     
     // Send via your existing method
     return await sendMessageToServer(content, recipientId, {
       tempId,
       clientTimestamp: clientTimestamp.toISOString(),
       ...options
     });
   };
   ```

## Testing the Implementation

### 1. Test Message Persistence
1. Send a message while offline
2. Check browser DevTools > Application > IndexedDB > MessageQueue
3. Verify message is stored with status 'pending'
4. Go back online - message should be sent automatically

### 2. Test Rate Limiting
1. Send 30+ messages rapidly
2. Should receive rate limit error after 30 messages
3. Wait 1 minute, should be able to send again

### 3. Test Spam Detection
1. Send the same message 3 times quickly
2. Should be flagged as spam and blocked
3. Try sending a very long message (2000+ characters)
4. Should be flagged for excessive length

### 4. Test Message Ordering
1. Send multiple messages rapidly
2. Check database - messages should have sequential `sequence` numbers
3. Messages should appear in correct order in UI

## Monitoring and Debugging

### 1. Check Redis Status
```bash
redis-cli info replication
redis-cli monitor  # Watch real-time commands
```

### 2. Check Rate Limiting Status
```bash
# Check user's current limits
redis-cli keys "rate_limit:*"
redis-cli keys "blocked:*"
redis-cli keys "penalty:*"
```

### 3. Database Queries for Debugging
```sql
-- Check message sequences
SELECT conversation_id, sequence, content, created_at 
FROM messages 
WHERE conversation_id = 'your-conversation-id' 
ORDER BY sequence;

-- Check for duplicate hashes
SELECT message_hash, COUNT(*) as count 
FROM messages 
WHERE message_hash IS NOT NULL 
GROUP BY message_hash 
HAVING count > 1;

-- Check recent messages with sequences
SELECT id, conversation_id, sequence, content, created_at
FROM messages 
ORDER BY created_at DESC 
LIMIT 20;
```

### 4. Frontend Debugging
```javascript
// Check message queue status
console.log('Failed messages:', await messageQueue.getFailedMessages());
console.log('Pending messages:', await messageQueue.getPendingMessages());

// Enable debug logging
localStorage.setItem('MSG_DEBUG', '1');
```

## Performance Monitoring

### 1. Monitor Slow Queries
Check your logs for entries with `[getConversations] slow response` or `[getMessages] slow response` to identify performance issues.

### 2. Monitor Rate Limiting
Check logs for rate limiting events:
```bash
grep "Applied penalty" your-log-file.log
grep "Rate limit exceeded" your-log-file.log
```

### 3. Monitor Message Queue
```javascript
// Add to your monitoring dashboard
const queueStats = {
  failedCount: await messageQueue.getFailedMessages().then(m => m.length),
  pendingCount: await messageQueue.getPendingMessages().then(m => m.length)
};
```

## Troubleshooting

### Common Issues

1. **Redis Connection Failed**
   ```bash
   # Check if Redis is running
   sudo systemctl status redis-server
   
   # Check Redis logs
   sudo journalctl -u redis-server -f
   ```

2. **Migration Failed**
   ```bash
   # Check migration status
   npx sequelize-cli db:migrate:status
   
   # Rollback if needed
   npx sequelize-cli db:migrate:undo
   ```

3. **IndexedDB Not Working**
   - Check browser compatibility
   - Verify HTTPS (required for some browsers)
   - Check browser storage quota

4. **Messages Not Being Retried**
   - Check browser console for errors
   - Verify message queue initialization
   - Check network connectivity

### Performance Issues

1. **Slow Message Loading**
   - Check database indexes are created
   - Monitor slow query logs
   - Consider adding more specific indexes

2. **High Redis Memory Usage**
   ```bash
   # Check Redis memory usage
   redis-cli info memory
   
   # Set memory limit if needed
   redis-cli config set maxmemory 256mb
   redis-cli config set maxmemory-policy allkeys-lru
   ```

## Next Steps

After Phase 1 is working correctly:

1. **Monitor Performance**: Watch for slow queries and high error rates
2. **Adjust Rate Limits**: Fine-tune based on actual usage patterns
3. **Plan Phase 2**: Implement caching and search functionality
4. **User Feedback**: Gather feedback on message reliability and performance

## Support

If you encounter issues:

1. Check the logs for specific error messages
2. Verify all environment variables are set correctly
3. Test each component individually (Redis, database, message queue)
4. Use the debugging tools provided above

The implementation is designed to fail gracefully - if Redis is down, rate limiting will be disabled but messages will still work. If IndexedDB fails, messages will still be sent but without offline persistence.