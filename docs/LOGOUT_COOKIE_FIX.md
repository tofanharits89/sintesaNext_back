# Logout Cookie Clearing Fix

## Problem Description

After logging out via the navbar, cookies were not being properly cleared, causing a refresh loop on app pages instead of redirecting to the login page.

## Root Cause

The issue was caused by **cookie attribute mismatch** between when cookies are set during login and when they're cleared during logout. Browsers require the **exact same attributes** (domain, path, sameSite, secure, httpOnly) to successfully delete a cookie.

### Specific Issues Found:

1. **socketToken cookie** was set with `httpOnly: false` during login but was being cleared with different attributes
2. **Cookie clearing logic** wasn't using the same `getCookieConfig()` function that was used when setting cookies
3. **Domain attribute** inconsistency - cookies set with specific domain weren't being cleared with the same domain
4. **Duplicate logout endpoint** in sessionRoutes.ts was using manual `clearCookie()` calls with hardcoded attributes instead of the standardized function

## Solution Implemented

### 1. Added New Cookie Clearing Function (`cookies.ts`)

Created `getCookieClearOptionsNonHttpOnly()` function to handle non-httpOnly cookies like `socketToken`:

```typescript
export function getCookieClearOptionsNonHttpOnly(): CookieOptions {
  const config = getCookieConfig();
  return {
    ...config,
    httpOnly: false, // Match non-httpOnly cookies
    maxAge: 0,
    expires: new Date(0), // Jan 1, 1970
  };
}
```

### 2. Updated `clearAllAuthCookies()` Function

Modified the function to use separate variants for httpOnly and non-httpOnly cookies:

```typescript
export function clearAllAuthCookies(res: any): void {
  const baseClear = getCookieClearOptions();
  const baseClearNonHttpOnly = getCookieClearOptionsNonHttpOnly();

  // Build variants for both httpOnly and non-httpOnly cookies
  const variants: any[] = [
    baseClear,
    { ...baseClear, domain: undefined },
  ];
  
  const variantsNonHttpOnly: any[] = [
    baseClearNonHttpOnly,
    { ...baseClearNonHttpOnly, domain: undefined },
  ];

  // ... domain variants handling ...

  // Clear httpOnly cookies
  for (const opts of variants) {
    for (const name of httpOnlyNames) {
      res.clearCookie(name, opts);
    }
  }
  
  // CRITICAL FIX: Clear non-httpOnly cookies with proper non-httpOnly options
  for (const opts of variantsNonHttpOnly) {
    for (const name of nonHttpOnlyNames) {
      res.clearCookie(name, opts);
    }
  }
}
```

### 3. Fixed Duplicate Logout Endpoint

Updated `sessionRoutes.ts` to use the standardized `clearAllAuthCookies()` function instead of manual `clearCookie()` calls.

**Before:**
```typescript
// Manual clearing with hardcoded attributes
res.clearCookie("sessionToken", {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict",
});
res.clearCookie("accessToken", { /* ... */ });
res.clearCookie("refreshToken", { /* ... */ });
```

**After:**
```typescript
// Use standardized function
clearAllAuthCookies(res);
logger.info("Authentication cookies cleared using standardized function");
```

## Cookies Being Cleared

The fix ensures the following cookies are properly cleared:

### HttpOnly Cookies:
- `accessToken`
- `refreshToken`
- `access_token` (legacy)
- `refresh_token` (legacy)
- `authToken` (legacy)
- `auth_token` (legacy)
- `token` (legacy)

### Non-HttpOnly Cookies:
- `socketToken` (used for Socket.IO authentication) ⭐ **CRITICAL**
- `socket_token` (legacy)
- `authState` (legacy)
- `auth_user` (legacy)

## Testing

To verify the fix works:

1. **Login** to the application
2. **Check cookies** in browser DevTools (Application > Cookies)
3. **Logout** via navbar
4. **Verify** all authentication cookies are deleted
5. **Confirm** you're redirected to login page without refresh loop

### Browser DevTools Check:
```javascript
// In console, check if cookies are present
document.cookie.split(';').filter(c => 
  c.includes('Token') || c.includes('token') || c.includes('auth')
);
// Should return empty array after logout
```

## Configuration Requirements

Ensure your `.env` file has consistent cookie configuration:

```env
# Cookie settings (optional - defaults to secure settings in production)
COOKIE_DOMAIN=            # Leave empty for default (current domain)
COOKIE_SECURE=true        # true in production, false in development
COOKIE_SAME_SITE=lax      # lax or strict
```

## Impact

✅ **Fixes refresh loop** after logout
✅ **Ensures complete session cleanup** on both frontend and backend
✅ **Prevents stale authentication** state
✅ **Improves security** by properly clearing all auth tokens
✅ **Consistent with enterprise best practices**

## Files Modified

1. `src/config/cookies.ts` - Added `getCookieClearOptionsNonHttpOnly()` and updated `clearAllAuthCookies()`
2. `src/routes/sessionRoutes.ts` - Replaced manual cookie clearing with standardized function

## Related Endpoints

- **Primary logout**: `POST /api/auth/logout` (authRoutes.ts)
- **Secondary logout**: `POST /api/v1/sessions/logout` (sessionRoutes.ts)
- **Frontend proxy**: `POST /api/auth/logout` (Next.js route)

Both backend endpoints now use the same standardized cookie clearing logic.

## Additional Notes

- The frontend also performs client-side cookie deletion as a backup (navbar.tsx lines 652-675)
- The fix handles multiple domain variants to ensure cookies are cleared even if set with different domain attributes
- The solution is backwards compatible with legacy cookie names
