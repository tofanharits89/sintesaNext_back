# 🏴‍☠️ Single Session Implementation - Quick Checklist

## ✅ Verification Checklist

### 1. Environment Configuration
- [ ] Check `.env` file has `AUTH_SINGLE_SESSION=1`
- [ ] Restart backend server after setting environment variable
- [ ] Verify with: `console.log(process.env.AUTH_SINGLE_SESSION)` in backend

### 2. Backend Components
- [x] **Login Manager** - Synchronous workflow ✅ (Fixed race condition)
- [x] **Socket Manager** - Clear disconnect messages ✅ (LOGGED_IN_ELSEWHERE)
- [x] **Auth Controller** - Calls workflow before session creation ✅ (await)

### 3. Frontend Components
- [x] **Socket Client** - Listens for session:expired ✅ (Line 162)
- [x] **Toast Notification** - Shows friendly message ✅ ("Logged in from another device")
- [x] **Redirect** - Goes to /login with reason ✅ (?reason=session_expired)

## 🧪 Quick Test (5 minutes)

### Step 1: Setup
```bash
# Backend
cd d:\backendNEx
# Ensure AUTH_SINGLE_SESSION=1 in .env
npm run dev

# Frontend (new terminal)
cd d:\frontendNEx
npm run dev
```

### Step 2: Test Single Session
1. **Browser 1 (Chrome):**
   - Go to http://localhost:3000
   - Log in with test credentials
   - ✅ Should see dashboard

2. **Browser 2 (Firefox/Incognito):**
   - Go to http://localhost:3000
   - Log in with **same credentials**
   - ✅ Should see dashboard

3. **Browser 1 (Check):**
   - ✅ Should see toast: "Logged in from another device"
   - ✅ Should auto-redirect to /login
   - ✅ Should NOT have access to protected pages

### Step 3: Verify Database
```sql
SELECT id, user_id, is_active, ip_address, created_at 
FROM sessions 
WHERE user_id = 'YOUR_USER_ID' 
ORDER BY created_at DESC 
LIMIT 5;
```
**Expected:** Only 1 session with `is_active = 1` (the newest one)

## 🔍 Debugging Commands

### Check Backend Logs
```bash
# In backend terminal, look for:
[Single Session] Starting single session workflow for user: <username>
[Single Session] Found X active session(s) to deactivate
[Single Session] Successfully deactivated X session(s)
[Single Session] Disconnected sockets for user: <user_id>
```

### Check Frontend Console
```javascript
// Should see in Browser 1 console:
[SocketClient] Session expired event received: LOGGED_IN_ELSEWHERE
[SocketClient] Clearing auth cookies
[SocketClient] Redirecting to login
```

### Verify Socket Connection
```javascript
// In browser console:
window.socketClient?.isConnected() // Should return true when logged in
```

## 🚨 Common Issues & Fixes

### Issue: Both browsers stay logged in

**Fix:**
```bash
# 1. Check environment variable
echo $AUTH_SINGLE_SESSION  # Should output: 1

# 2. Restart backend
# Kill backend process and restart

# 3. Clear all sessions in database
UPDATE sessions SET is_active = 0 WHERE user_id = 'YOUR_USER_ID';
```

### Issue: No toast message appears

**Fix:**
- Check browser console for errors
- Verify Socket.IO is connected: Look for WebSocket connection in DevTools → Network
- Ensure toast provider is in layout.tsx

### Issue: Old session not disconnected

**Fix:**
```typescript
// Check if Socket.IO is running:
// Backend console should show:
Socket.IO server listening on port: 88
```

## 📊 Monitoring

### Session Statistics
```bash
# Call this endpoint to see active sessions:
curl http://localhost:88/api/sessions/stats
```

### Real-time Monitoring
```bash
# Watch backend logs:
tail -f logs/app.log | grep "Single Session"
```

## ✅ Success Criteria

Your single session implementation is working correctly if:

1. ✅ Only one session is active per user in database
2. ✅ Old device shows "Logged in from another device" message
3. ✅ Old device redirects to login automatically
4. ✅ Old device cannot access protected pages
5. ✅ New device works normally

## 🎯 Performance Expectations

- **Login Time:** < 500ms (includes session invalidation)
- **Socket Disconnect:** < 300ms (event delivery)
- **Redirect Time:** < 200ms (after disconnect)
- **Total UX:** User sees logout within 1 second of new login

## 📝 Notes

- Single session mode is **enabled by default** in .env.example
- Session invalidation is now **synchronous** (no race conditions)
- Socket messages are **user-friendly** ("logged in from another device")
- System is **secure** - no way to bypass validation

---

**Need Help?** Check `/docs/SINGLE_SESSION_IMPLEMENTATION.md` for detailed documentation.
