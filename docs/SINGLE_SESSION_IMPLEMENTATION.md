# Single Session Implementation Guide

## Overview
This document describes the single session authentication logic implemented in the system. When enabled, users can only have one active session at a time. Logging in from a new device will automatically log out the previous session.

## Architecture

### Backend Components

#### 1. Environment Configuration
Located in `.env.example` (line 80):
```env
AUTH_SINGLE_SESSION=1
```

**Important:** Ensure this is set to `1` in your production `.env` file to enable single session mode.

#### 2. Login Manager (`src/services/session/loginManager.ts`)
The core single session logic is in `executeLoginCacheInvalidationWorkflow()`:

**Workflow:**
1. Check if `AUTH_SINGLE_SESSION=1` (if not, skip enforcement)
2. Find all active sessions for the user
3. Deactivate all existing sessions in the database
4. Invalidate all session caches (Redis)
5. Disconnect active Socket.IO connections with reason: `LOGGED_IN_ELSEWHERE`

**Key Features:**
- Runs **synchronously** before new session creation (fixed race condition)
- Uses 2-second timeout for cache invalidation to prevent blocking
- Emits clear socket event to notify old devices

#### 3. Login Controller (`src/controllers/auth.controller.ts`)
Integrated at lines 79-99:
```typescript
// Execute single session workflow SYNCHRONOUSLY before creating new session
await SessionService.executeLoginCacheInvalidationWorkflow(user.id, sessionInfo);
```

**Critical Fix Applied:**
- Changed from `setImmediate()` (background) to `await` (synchronous)
- Ensures old sessions are invalidated BEFORE new session exists
- Prevents race condition where multiple sessions could be active

#### 4. Socket Manager (`src/services/session/socketManager.ts`)
Handles real-time disconnection:
- Emits `session:expired` event with payload:
  ```typescript
  {
    userId: string,
    reason: 'LOGGED_IN_ELSEWHERE',
    message: 'You have been logged in from another device',
    displayMessage: 'Your account was accessed from another device. Please log in again.',
    requiresReauth: true,
    timestamp: number
  }
  ```
- Waits 300ms for event delivery before forcing disconnect
- Ensures graceful client-side handling

### Frontend Components

#### 1. Socket Client (`src/lib/SocketClient.ts`)
Listens for `session:expired` events (line 162):

**Behavior on Receipt:**
1. Shows toast notification: "Logged in from another device"
2. Clears all auth cookies immediately
3. Dispatches custom events for app-wide handling
4. Calls backend `/api/auth/logout` to clear HttpOnly cookies
5. Redirects to `/login?reason=session_expired` after 100ms

**User Experience:**
- Clear, friendly message explaining why they were logged out
- 5-second toast duration for important notification
- Automatic cleanup prevents stale auth state

#### 2. Next.js Middleware (`middleware.ts`)
Validates sessions on every request:
- Checks session validity via backend `/auth/session/validate`
- Uses 15-second cache TTL for performance
- Implements cache bypass for recently logged-out sessions
- Redirects to login if session is invalid

## Flow Diagram

```
User A logs in on Device 1
        ↓
    Active Session Created (Session ID: ABC)
        ↓
User A logs in on Device 2
        ↓
[Backend] Login Controller receives request
        ↓
[Backend] executeLoginCacheInvalidationWorkflow()
        ├─ Find all active sessions for User A
        ├─ Deactivate Session ABC in database
        ├─ Clear Session ABC from Redis cache
        └─ Disconnect Socket.IO for Device 1 with reason: LOGGED_IN_ELSEWHERE
        ↓
[Device 1] Socket receives 'session:expired' event
        ├─ Show toast: "Logged in from another device"
        ├─ Clear all auth cookies
        └─ Redirect to /login?reason=session_expired
        ↓
[Backend] Create new session for Device 2 (Session ID: XYZ)
        ↓
User A is now logged in ONLY on Device 2
```

## Security Features

### 1. Session Fixation Prevention
- All old sessions are invalidated on new login
- New session tokens are generated
- No token reuse across devices

### 2. Cache Consistency
- Multi-layer cache invalidation (Redis + in-memory)
- Bypass flags prevent stale cache hits
- 15-second security-optimized TTL

### 3. Real-time Enforcement
- Socket.IO provides instant disconnection
- No polling required for session validation
- Graceful degradation if sockets fail

### 4. Protected Routes
- Next.js middleware enforces authentication
- Backend validates every API request
- Double-layer security (frontend + backend)

## Testing

### Manual Testing Steps

1. **Enable Single Session Mode:**
   ```bash
   # In backend/.env
   AUTH_SINGLE_SESSION=1
   ```

2. **Test Scenario:**
   - Open browser A, log in as User X
   - Verify dashboard loads, socket connects
   - Open browser B (or incognito), log in as User X
   - **Expected Result:** Browser A shows toast "Logged in from another device" and redirects to login
   - Verify Browser B remains logged in

3. **Verify Database:**
   ```sql
   SELECT id, user_id, is_active, created_at 
   FROM sessions 
   WHERE user_id = 'USER_X_ID' 
   ORDER BY created_at DESC;
   ```
   - Should show only 1 active session (most recent)
   - Old sessions should have `is_active = 0`

4. **Check Logs:**
   ```
   [Single Session] Found X active session(s) to deactivate
   [Single Session] Successfully deactivated X session(s)
   [Single Session] Disconnected sockets for user
   ```

### Automated Testing

Located in `src/tests/auth/`:
- `e2e-auth-flow.test.ts` - Full authentication flow
- `logout-flow-integration.test.ts` - Logout and session cleanup
- `cache-invalidation.test.ts` - Cache consistency

## Configuration Options

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `AUTH_SINGLE_SESSION` | `0` | Enable (`1`) or disable (`0`) single session mode |
| `FRONTEND_URL` | `http://localhost:3000` | Frontend URL for cache invalidation |
| `SESSION_CLEANUP_INTERVAL` | `300000` | How often to clean expired sessions (ms) |
| `MAX_CONNECTIONS_PER_USER` | `5` | Max socket connections per user (not affected by single session) |

### Tuning Parameters

**Session Timeout** (`src/models/Session.ts`):
- Default: 8 hours
- Configurable via JWT_EXPIRES_IN

**Cache TTL** (`middleware.ts`):
- Session validation cache: 15 seconds
- Security age limit: 10 seconds

**Socket Disconnect Delay** (`socketManager.ts`):
- Event delivery wait: 300ms
- Ensures message reaches client before disconnect

## Troubleshooting

### Issue: User not logged out on new device login

**Diagnosis:**
1. Check `AUTH_SINGLE_SESSION` in `.env`: `echo $AUTH_SINGLE_SESSION`
2. Verify backend logs for `[Single Session]` entries
3. Check if Socket.IO is connected on old device

**Solution:**
- Ensure `AUTH_SINGLE_SESSION=1`
- Restart backend server after changing env variable
- Verify socket connection with browser DevTools → Network → WS

### Issue: Both devices remain logged in

**Diagnosis:**
- Check if workflow is running in background (should be synchronous now)
- Verify database: Are old sessions deactivated?

**Solution:**
- Ensure latest code is deployed (synchronous workflow fix)
- Check for database connection issues
- Review backend logs for errors in `executeLoginCacheInvalidationWorkflow`

### Issue: Frontend doesn't show "logged in elsewhere" message

**Diagnosis:**
1. Check browser console for socket events
2. Verify `session:expired` event is received
3. Check if toast library is initialized

**Solution:**
- Ensure Socket.IO is connected before login
- Verify toast provider is wrapped around app
- Check for JavaScript errors blocking event handler

## Best Practices

1. **Always Enable in Production:**
   ```bash
   AUTH_SINGLE_SESSION=1
   ```

2. **Monitor Session Activity:**
   - Use `/api/sessions/stats` endpoint
   - Track concurrent sessions per user
   - Alert on suspicious patterns

3. **User Communication:**
   - Document single session behavior in user guide
   - Train users to expect logout on new device login
   - Provide clear error messages

4. **Graceful Degradation:**
   - System works even if Socket.IO fails
   - Middleware still blocks invalid sessions
   - Users redirected on next page load

5. **Performance Optimization:**
   - Cache invalidation uses batch operations
   - Socket disconnection is asynchronous where possible
   - Database queries use indexed fields

## Future Enhancements

1. **Session Management Dashboard:**
   - Allow users to view active sessions
   - Manual session revocation
   - Device fingerprinting

2. **Configurable Session Limits:**
   - Allow N active sessions per user
   - Priority-based session management
   - Device whitelisting

3. **Enhanced Notifications:**
   - Email alerts on new device login
   - SMS/push notifications
   - Geographic anomaly detection

4. **Audit Trail:**
   - Log all session creations/deletions
   - Track device/location information
   - Compliance reporting

## References

- [Session Model](../src/models/Session.ts)
- [Login Manager](../src/services/session/loginManager.ts)
- [Auth Controller](../src/controllers/auth.controller.ts)
- [Socket Manager](../src/services/session/socketManager.ts)
- [Frontend Socket Client](../../frontendNEx/src/lib/SocketClient.ts)

---

**Last Updated:** 2025-01-10
**Version:** 2.0 (Single Session Enforcement Active)
