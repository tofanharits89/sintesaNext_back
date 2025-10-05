# Bug Fix: Background Token Refresh "Cannot set headers after they are sent"

## Issue Summary

When a JWT token expired, the system was throwing the error:

```
Background token refresh failed: Cannot set headers after they are sent to the client
```

## Root Cause Analysis

### The Problem Flow:

1. **JWT Token Expires** → User makes a request with an expired access token
2. **validateSessionLight endpoint** → Catches the JWT expiration error and immediately sends response `{ success: false }`
3. **Auth Middleware** → Detects token expiration and schedules a background token refresh using `setImmediate()`
4. **Background Refresh** → Tries to set new cookies on the response object
5. **Error** → Response was already sent in step 2, so setting cookies fails with "Cannot set headers after they are sent to the client"

### Technical Details:

- **File**: `backendNEx/src/middleware/auth.ts`
- **Function**: `backgroundTokenRefresh()` (line ~530)
- **Issue**: The function was calling `res.cookie()` without checking if the response had already been sent

## The Fix

### 1. Session Validation Handler (`session-validation.handler.ts`)

**Added explicit JWT error handling** to catch and return errors immediately without triggering background operations:

```typescript
// Verify JWT
logger.info(`[Session Validation Light] Step 1: Verifying JWT...`);
let validation;
try {
  validation = await verifyAccessToken(token);
} catch (jwtError: any) {
  // JWT verification failed - log and return immediately without triggering any background operations
  logger.warn(`[Session Validation Light] ❌ FAILED: JWT verification failed`, {
    error: jwtError.message,
    type: jwtError.type || jwtError.name,
    tokenHash: tokenHash?.substring(0, 12) + "...",
  });
  return { success: false, reason: "INVALID_JWT", error: jwtError.message };
}
```

### 2. Auth Middleware (`auth.ts`)

**Added response header check** before setting cookies in background refresh:

```typescript
// CRITICAL FIX: Only set cookies if response hasn't been sent yet
if (!res.headersSent) {
  res.cookie("accessToken", newAccess.token, getAccessTokenCookieOptions());
  res.cookie("refreshToken", newRefresh.token, getRefreshTokenCookieOptions());

  logger.info("Background token refresh completed - cookies set", {
    refreshKey: refreshKey.substring(0, 8) + "...",
    sessionId: refreshSession?.id,
  });
} else {
  logger.debug("Background token refresh completed but response already sent - cookies not set", {
    refreshKey: refreshKey.substring(0, 8) + "...",
    sessionId: refreshSession?.id,
  });
}
```

## Why This Works

1. **Prevents the error**: By checking `res.headersSent`, we avoid trying to modify headers after the response is sent
2. **Graceful degradation**: If the response is already sent, the background refresh still updates the session in the database, but doesn't try to set cookies
3. **Better logging**: Clear distinction between successful cookie setting and cases where response was already sent

## Testing Recommendations

1. **Test expired token scenario**:
   - Login with a user
   - Wait for token to expire (or manually expire it)
   - Make a request to `/auth/validate-session-light`
   - Verify no "Cannot set headers" error appears in logs

2. **Test concurrent requests**:
   - Make multiple simultaneous requests with an expired token
   - Verify only one background refresh is triggered (deduplication)
   - Verify no header errors occur

3. **Test normal flow**:
   - Verify background refresh still works when response hasn't been sent
   - Verify cookies are properly set in normal authentication flow

## Related Files Modified

- `backendNEx/src/middleware/auth.ts` - Added `res.headersSent` check
- `backendNEx/src/modules/auth/handlers/session-validation.handler.ts` - Added explicit JWT error handling

## Impact

- **Low risk**: Changes are defensive and only prevent errors
- **No breaking changes**: Normal authentication flow unchanged
- **Better error handling**: More graceful handling of edge cases
