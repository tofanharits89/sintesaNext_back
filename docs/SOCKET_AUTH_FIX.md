# Fix: Socket Authentication Error - Cannot Read 'end' of Undefined

## Problem Description

After the session management fixes, socket connections fail with the error:

```
TypeError: Cannot read properties of undefined (reading 'end')
at socketAuthMiddleware.ts:228:33
```

This prevents WebSocket connections from being established, breaking real-time features.

## Root Cause

The socket authentication middleware was trying to call `res.writeHead(401).end()` in error handlers, but the `res` object can be `undefined` in certain scenarios, particularly when:

1. JWT token is expired
2. The error is caught in the catch block
3. The response object is not properly passed through the middleware chain

The issue was exacerbated by the JWT verification now throwing a `JWTError` with `type: 'EXPIRED'` instead of the old error format.

## Solution

Added defensive checks before calling `res.writeHead()` and `res.end()`:

### 1. Check if `res` exists and has the required methods

```typescript
if (res && typeof res.writeHead === "function") {
  return res.writeHead(401).end(errorMessage);
}
```

### 2. Fallback to `next(error)` if `res` is unavailable

```typescript
return next(new Error(errorMessage));
```

### 3. Handle new JWT error format

```typescript
// Handle JWT errors properly
const isExpired =
  error.type === "EXPIRED" ||
  error.message?.includes("expired") ||
  error.name === "TokenExpiredError";
```

### 4. Wrap response sending in try-catch

```typescript
try {
  return res.writeHead(401).end(errorMessage);
} catch (resError: any) {
  logger.error("[Socket Auth] Failed to send error response:", resError);
}
```

## Files Changed

- `backendNEx/src/socket/middleware/socketAuthMiddleware.ts`
  - `verifyJWTMiddleware()` - Added defensive checks
  - `validateUserMiddleware()` - Added defensive checks
  - `setupLegacyAuthenticationMiddleware()` - Added defensive checks

## Changes Made

### Before (Unsafe)

```typescript
catch (error: any) {
  logger.error("[Socket Auth] Engine middleware error:", error);
  if (error.message?.includes('expired')) {
    return res.writeHead(401).end("Token expired"); // ❌ res might be undefined
  }
}
```

### After (Safe)

```typescript
catch (error: any) {
  logger.error("[Socket Auth] Engine middleware error:", error);

  const isExpired = error.type === 'EXPIRED' ||
                    error.message?.includes('expired') ||
                    error.name === 'TokenExpiredError';
  const errorMessage = isExpired ? "Token expired" : "Authentication failed";

  // Safely send response if res is available
  if (res && typeof res.writeHead === 'function') {
    try {
      return res.writeHead(401).end(errorMessage);
    } catch (resError: any) {
      logger.error("[Socket Auth] Failed to send error response:", resError);
    }
  }

  // Fallback to next() with error
  return next(new Error(errorMessage));
}
```

## Testing

### Test Socket Connection

```javascript
// Frontend
const socket = io("http://localhost:5000", {
  auth: {
    token: "your-jwt-token",
  },
});

socket.on("connect", () => {
  console.log("✅ Connected successfully");
});

socket.on("connect_error", (error) => {
  console.error("❌ Connection failed:", error.message);
});
```

### Test Expired Token

```javascript
// Use an expired token
const socket = io("http://localhost:5000", {
  auth: {
    token: "expired-jwt-token",
  },
});

// Should receive "Token expired" error, not crash
socket.on("connect_error", (error) => {
  console.log("Expected error:", error.message); // "Token expired"
});
```

### Test Invalid Token

```javascript
// Use an invalid token
const socket = io("http://localhost:5000", {
  auth: {
    token: "invalid-token",
  },
});

// Should receive "Invalid authentication token" error
socket.on("connect_error", (error) => {
  console.log("Expected error:", error.message);
});
```

## Verification

After applying the fix:

1. ✅ Socket connections work with valid tokens
2. ✅ Expired tokens return proper error message (no crash)
3. ✅ Invalid tokens return proper error message (no crash)
4. ✅ No unhandled promise rejections
5. ✅ Real-time features work normally

## Related Issues

This fix is related to:

- Session management fixes (KICKED_USER_LOGIN_FIX.md)
- Performance optimizations (LOADING_PERFORMANCE_FIX.md)
- JWT error handling improvements

## Prevention

To prevent similar issues in the future:

### 1. Always check response object

```typescript
if (res && typeof res.writeHead === "function") {
  // Safe to use res
}
```

### 2. Always provide fallback

```typescript
if (res) {
  return res.writeHead(401).end(message);
}
return next(new Error(message)); // Fallback
```

### 3. Wrap in try-catch

```typescript
try {
  return res.writeHead(401).end(message);
} catch (error) {
  logger.error("Failed to send response:", error);
  return next(new Error(message));
}
```

### 4. Handle all JWT error types

```typescript
const isExpired =
  error.type === "EXPIRED" || // New format
  error.message?.includes("expired") || // Message check
  error.name === "TokenExpiredError"; // Old format
```

## Monitoring

Watch for these log messages:

```
✅ Good:
[Socket Auth] JWT verification successful
[Socket Auth] User validation successful
[Socket Auth] Engine middleware authenticated user

⚠️ Expected (not errors):
[Socket Auth] JWT verification failed (expired token)
[Socket Auth] No authentication token provided

❌ Bad (investigate):
[Socket Auth] Failed to send error response
Unhandled Promise Rejection
Cannot read properties of undefined
```

## Conclusion

The fix ensures socket authentication handles all error cases gracefully without crashing. The middleware now:

1. Checks if response object exists before using it
2. Provides fallback error handling via `next(error)`
3. Handles all JWT error formats (old and new)
4. Wraps response sending in try-catch for safety

This makes the socket authentication more robust and prevents crashes when tokens expire or are invalid.
