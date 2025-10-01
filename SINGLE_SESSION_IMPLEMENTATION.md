# Single Session Login Implementation

## Overview
This document describes the single session login implementation that ensures only one active session per user across all devices.

## Current Status
✅ **IMPLEMENTED AND ACTIVE** (as of 2025-10-01)

## Configuration
The feature is controlled by the environment variable in `.env`:
```env
AUTH_SINGLE_SESSION=1  # Enable single session mode
```

Set to `0` or remove to allow multiple concurrent sessions per user.

## How It Works

### Login Flow with Single Session
When a user logs in from a new device:

1. **Password Verification** - User credentials are verified
2. **Single Session Check** - System checks if `AUTH_SINGLE_SESSION=1`
3. **Find Active Sessions** - Query database for all active sessions for this user
4. **Deactivate Old Sessions** - Mark all existing sessions as `is_active: false`
5. **Invalidate Caches** - Clear session and auth caches for old sessions
6. **Disconnect Sockets** - Force disconnect Socket.IO connections from old devices
7. **Create New Session** - Generate new session for the current login
8. **Notify Old Devices** - Send `session:expired` event to disconnected clients

### Implementation Details

#### File: `src/services/session/loginManager.ts`
```typescript
static async executeLoginCacheInvalidationWorkflow(userId: string, sessionInfo?: any)
```

**Steps:**
1. Check if single session mode is enabled
2. Find all active sessions for the user
3. Deactivate sessions in database
4. Clear caches (with 2-second timeout to prevent blocking)
5. Disconnect active Socket.IO connections (non-blocking)

#### Key Features:
- ✅ **Non-blocking** - Uses `setImmediate()` for socket disconnection
- ✅ **Timeout Protection** - 2-second timeout on cache invalidation
- ✅ **Error Handling** - Errors don't block new login
- ✅ **Logging** - Comprehensive logging with `[Single Session]` prefix

## User Experience

### On New Device Login:
1. User enters credentials on Device B
2. Login succeeds immediately
3. Old session on Device A is invalidated in background

### On Old Device (Device A):
1. Receives `session:expired` Socket.IO event
2. Socket connection is forcefully closed
3. Frontend detects session expiry
4. User is redirected to login page with message: "Your session has expired. Please login again."

## Database Schema
Sessions are tracked in the `sessions` table:
```sql
- id (UUID)
- user_id (UUID) - Foreign key to users
- token_hash (VARCHAR) - Hashed access token
- refresh_token_hash (VARCHAR) - Hashed refresh token
- is_active (BOOLEAN) - Session active status
- user_agent (TEXT) - Device/browser info
- ip_address (VARCHAR) - IP address
- expires_at (DATETIME) - Session expiry
- created_at (DATETIME)
- updated_at (DATETIME)
```

## Cache Management
When single session login occurs:

### Caches Cleared:
1. **Session Cache** - `session:token:{tokenHash}`
2. **Auth Cache** - `auth:{tokenHash}`
3. **Refresh Token Cache** - `refresh:{refreshTokenHash}`

### Caches Preserved:
- New session cache (just created)
- User profile cache
- Application data cache

## Socket.IO Integration

### Event: `session:expired`
Emitted to old devices when single session login occurs:
```javascript
socket.emit('session:expired', {
  userId: 'user-uuid',
  reason: 'New login from another device',
  message: 'Session revoked'
});
```

### Frontend Handling
Frontend should listen for this event:
```typescript
socket.on('session:expired', (data) => {
  // Clear local auth state
  clearAuthToken();
  // Redirect to login
  router.push('/login?reason=session_expired');
  // Show notification
  toast.error('Your session has expired. Please login again.');
});
```

## Security Considerations

### Why Single Session?
1. **Prevent Account Sharing** - Reduces unauthorized access
2. **Compliance** - Some regulations require single session
3. **Security** - Limits attack surface
4. **Audit Trail** - Easier to track user activity

### Security Features:
- ✅ Token hashing in database
- ✅ HttpOnly cookies for access tokens
- ✅ Immediate cache invalidation
- ✅ Force socket disconnection
- ✅ Session expiry tracking

## Performance Optimization

### Non-Blocking Design:
```typescript
// Cache invalidation with timeout
await Promise.race([
  Promise.allSettled(cacheInvalidationPromises),
  new Promise((resolve) => setTimeout(resolve, 2000))
]);

// Socket disconnection in background
setImmediate(async () => {
  await SocketManager.disconnectUserSockets(userId, 'New login from another device');
});
```

### Why This Matters:
- Login completes in ~200-500ms
- Old session cleanup happens asynchronously
- No user-facing delays

## Testing

### Manual Testing:
1. Login on Device A (e.g., Chrome)
2. Login on Device B (e.g., Firefox) with same credentials
3. Verify Device A is logged out automatically
4. Check backend logs for `[Single Session]` messages

### Expected Logs:
```
[Single Session] Starting single session workflow for user: {userId}
[Single Session] Found 1 active session(s) to deactivate for user: {userId}
[Single Session] Invalidated cache for session: {sessionId}
[Single Session] Disconnected sockets for user: {userId}
[Single Session] Successfully deactivated 1 session(s) for user: {userId}
```

## Troubleshooting

### Issue: Old device not logged out
**Check:**
1. Is `AUTH_SINGLE_SESSION=1` in `.env`?
2. Are backend logs showing `[Single Session]` messages?
3. Is Socket.IO connected on old device?

### Issue: Login is slow
**Check:**
1. Cache invalidation timeout (should be 2 seconds max)
2. Database query performance
3. Network latency to frontend

### Issue: Both sessions remain active
**Check:**
1. Environment variable is set correctly
2. Backend was restarted after config change
3. Database sessions table has `is_active` column

## Configuration Options

### Multiple Sessions (Default Behavior):
```env
# Allow multiple concurrent sessions
AUTH_SINGLE_SESSION=0
# or remove the variable entirely
```

### Single Session (Enforced):
```env
# Only one active session per user
AUTH_SINGLE_SESSION=1
```

## Monitoring

### Metrics to Track:
- Number of single session logouts per day
- Average time to invalidate old sessions
- Socket disconnection success rate
- Cache invalidation performance

### Log Queries:
```bash
# Count single session events
grep "[Single Session]" logs/combined.log | wc -l

# Find failed disconnections
grep "[Single Session] Failed to disconnect" logs/error.log

# Check performance
grep "[Single Session] Successfully deactivated" logs/combined.log
```

## Future Enhancements

### Potential Improvements:
1. **Grace Period** - Allow 30-second overlap for device switching
2. **Device Management** - Let users see and revoke specific sessions
3. **Trusted Devices** - Allow multiple sessions for trusted devices
4. **Session Limit** - Allow N concurrent sessions instead of just 1
5. **Notification** - Email/SMS when new login detected

## Related Files
- `src/services/session/loginManager.ts` - Main implementation
- `src/services/session/socketManager.ts` - Socket disconnection
- `src/services/session/cacheManager.ts` - Cache key generation
- `src/controllers/auth.controller.ts` - Login endpoint
- `.env` - Configuration

## Support
For issues or questions, check:
1. Backend logs: `logs/combined.log`
2. Error logs: `logs/error.log`
3. This documentation
4. Code comments in `loginManager.ts`
