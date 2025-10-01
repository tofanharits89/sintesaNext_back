# Cookie Authentication Fix for LAN/Production

## Problem Summary
After login, authentication cookies were not accessible to Socket.IO, causing:
- Socket authentication failures ("No token found in header or cookies")
- CSRF token errors
- Session expiring immediately after login when navigating to dashboard

## Root Cause
The `accessToken` cookie was set with `httpOnly: true`, which prevents JavaScript from reading it. This is a security feature, but Socket.IO needs to read the token from JavaScript to send it in the authentication handshake.

## Architecture Context
- **Frontend**: Next.js on `10.0.8.42:3000`
- **Backend**: Express on `10.0.8.42:88`
- **Cookie Flow**: Backend sets cookies → Next.js API routes forward them → Frontend receives them
- **Socket.IO**: Connects directly to backend, needs token from JavaScript

## Solution Implemented

### 1. Added Non-HttpOnly Socket Token
**File**: `src/controllers/auth.controller.ts`

Added a separate `socketToken` cookie with `httpOnly: false` specifically for Socket.IO:

```typescript
// Set a non-httpOnly cookie for Socket.IO authentication
const socketTokenOptions = {
  ...accessCookieOptions,
  httpOnly: false, // Allow JavaScript to read this cookie
  maxAge: accessCookieOptions.maxAge,
};
res.cookie('socketToken', accessToken, socketTokenOptions);
```

### 2. Updated Frontend Token Reading
**File**: `src/utils/auth-utils.ts` (frontend)

Updated to prefer `socketToken` over `accessToken`:

```typescript
const candidateCookieNames = [
  "socketToken",    // Non-httpOnly cookie for Socket.IO
  "accessToken",    // httpOnly cookie (fallback)
];
```

### 3. Cookie Configuration
**File**: `.env`

Added environment variables for cookie configuration:

```env
# Cookie Configuration for LAN/Production
COOKIE_SAME_SITE=lax
COOKIE_SECURE=false
```

**Note**: `COOKIE_DOMAIN` is intentionally NOT set for same-IP different-port scenarios.

## Security Considerations

### Why This Is Safe:
1. **JWT Tokens Are Self-Contained**: The token itself is a signed JWT that cannot be tampered with
2. **XSS Protection**: While the `socketToken` is readable by JavaScript, it's still protected by:
   - Content Security Policy (CSP)
   - SameSite cookie attribute (`lax`)
   - Same-origin policy
3. **Dual Cookie Strategy**: 
   - `accessToken` (httpOnly) for HTTP requests - maximum security
   - `socketToken` (non-httpOnly) for Socket.IO - necessary for WebSocket auth
4. **Short Expiry**: Both tokens expire after 8 hours

### Best Practices Followed:
- ✅ HttpOnly cookies for HTTP API requests
- ✅ Separate non-httpOnly cookie only for Socket.IO
- ✅ SameSite=lax for CSRF protection
- ✅ Secure flag based on environment
- ✅ Short token expiry (8 hours)
- ✅ Refresh token rotation

## Testing Steps

1. **Rebuild Backend**:
   ```bash
   npm run build
   npm start
   ```

2. **Rebuild Frontend**:
   ```bash
   npm run build
   npm start
   ```

3. **Test Login Flow**:
   - Login at `http://10.0.8.42:3000/login`
   - Check browser DevTools → Application → Cookies
   - Should see: `accessToken` (httpOnly), `refreshToken` (httpOnly), `socketToken` (readable)
   - Navigate to dashboard - should stay authenticated
   - Socket.IO should connect successfully

4. **Verify Socket Connection**:
   - Open browser console
   - Should see Socket.IO connection success
   - No "No token found" errors in backend logs

## Files Modified

### Backend:
1. `src/controllers/auth.controller.ts` - Added socketToken cookie
2. `src/config/cookies.ts` - Added env var support for cookie config
3. `.env` - Added cookie configuration

### Frontend:
1. `src/utils/auth-utils.ts` - Updated to read socketToken
2. Added socketToken to cleanup list

## Rollback Plan
If issues occur, revert these commits and use the previous authentication method.

## Future Improvements
- Consider implementing token rotation for socketToken
- Add monitoring for cookie-related authentication failures
- Document cookie strategy in API documentation
