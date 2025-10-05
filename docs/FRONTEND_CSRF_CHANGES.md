# Frontend CSRF Changes

## Summary

**Good news!** Your frontend code doesn't need any changes. The backend has been updated to maintain full compatibility with your existing frontend implementation.

## What the Backend Now Does

### 1. Dual Cookie Strategy

The backend now sets **two cookies** for CSRF protection:

1. **`psifi.x-csrf-token`** (or `__Host-psifi.x-csrf-token` with HTTPS)
   - HttpOnly cookie used by `csrf-csrf` for validation
   - Not readable by JavaScript
   - Contains the signed token for server-side verification

2. **`XSRF-TOKEN`** (your existing cookie)
   - Readable by JavaScript (not httpOnly)
   - Contains the actual token value
   - Used by your frontend to send in the `X-CSRF-Token` header

### 2. Token Flow

```
1. Frontend requests: GET /api/v1/csrf-token
2. Backend generates token and sets both cookies:
   - psifi.x-csrf-token (httpOnly) ← for backend validation
   - XSRF-TOKEN (readable) ← for frontend to read
3. Frontend reads XSRF-TOKEN cookie
4. Frontend sends token in X-CSRF-Token header
5. Backend validates using csrf-csrf library
```

## Your Frontend Code (No Changes Needed)

Your existing implementation in `frontendNEx/src/lib/httpClient.ts` continues to work:

```typescript
// ✅ This still works - no changes needed
const csrf = getCookie("XSRF-TOKEN") || lastCsrfToken;
if (csrf) {
  h["X-CSRF-Token"] = csrf;
}
```

### What's Already Working

1. **Token Fetching**: Your `ensureCsrfToken()` function fetches from `/csrf-token` ✅
2. **Cookie Reading**: Your `getCookie("XSRF-TOKEN")` reads the token ✅
3. **Header Sending**: Your `X-CSRF-Token` header is sent correctly ✅
4. **Error Handling**: Your 403 EBADCSRFTOKEN retry logic still works ✅
5. **Axios Config**: Your `xsrfCookieName` and `xsrfHeaderName` are compatible ✅

## Testing Checklist

To verify everything works after deployment:

1. **Login Flow**
   - [ ] Can log in successfully
   - [ ] CSRF token is fetched before login
   - [ ] No CSRF errors in console

2. **Protected Endpoints**
   - [ ] POST/PUT/DELETE requests work
   - [ ] CSRF token is automatically attached
   - [ ] No 403 CSRF errors

3. **Token Refresh**
   - [ ] Token refresh works after expiry
   - [ ] New CSRF token is fetched after refresh
   - [ ] No authentication loops

4. **Cookie Inspection** (Browser DevTools → Application → Cookies)
   - [ ] `XSRF-TOKEN` cookie is present and readable
   - [ ] `psifi.x-csrf-token` cookie is present (httpOnly)
   - [ ] Both cookies have correct domain/path/sameSite settings

## Optional: Header Name Consistency

While your current setup works (HTTP headers are case-insensitive), you could optionally update the header name for consistency:

```typescript
// Current (works fine):
h["X-CSRF-Token"] = csrf;

// Optional update for consistency:
h["x-csrf-token"] = csrf;
```

This is **not required** - both work identically.

## Troubleshooting

### If you see CSRF errors:

1. **Check cookies are set**:
   ```javascript
   console.log(document.cookie);
   // Should include: XSRF-TOKEN=...
   ```

2. **Check token is sent**:
   - Open DevTools → Network
   - Check POST/PUT/DELETE requests
   - Verify `x-csrf-token` header is present

3. **Check backend logs**:
   - Look for CSRF validation errors
   - Verify `CSRF_SECRET` is set in environment

4. **Clear cookies and retry**:
   ```javascript
   window.__clearAuthCookies();
   // Then refresh page and try again
   ```

## Environment Variables

Make sure your backend has:

```bash
CSRF_SECRET=your-generated-secret-here
CSRF_ENABLED=true
COOKIE_SECURE=false  # true for HTTPS/production
COOKIE_SAME_SITE=lax
```

## Migration Benefits

- ✅ **No frontend code changes required**
- ✅ **Backward compatible with existing implementation**
- ✅ **More secure with modern csrf-csrf library**
- ✅ **Active maintenance and security updates**
- ✅ **Better error handling and validation**

## Summary

**You don't need to change anything in your frontend!** The backend migration maintains full compatibility with your existing CSRF implementation. Just deploy the backend changes and everything should continue working seamlessly.
