# CSRF Migration: csurf → csrf-csrf

## Overview

Migrated from the deprecated `csurf` package to the actively maintained `csrf-csrf` package.

## Changes Made

### 1. Package Updates

- **Removed**: `csurf` and `@types/csurf`
- **Added**: `csrf-csrf` (includes TypeScript definitions)

### 2. Implementation Changes

#### Old (csurf):

```typescript
import csrf from "csurf";

const csrfProtection = csrf({
  cookie: {
    key: "_csrf",
    httpOnly: true,
    sameSite: "lax",
    secure: false,
  },
});

// Token generation
const token = req.csrfToken();
```

#### New (csrf-csrf):

```typescript
import { doubleCsrf } from "csrf-csrf";

const { generateCsrfToken, doubleCsrfProtection } = doubleCsrf({
  getSecret: () => process.env.CSRF_SECRET || "default-csrf-secret",
  getSessionIdentifier: (req) => req.sessionID || "",
  cookieName: "__Host-psifi.x-csrf-token", // Use without __Host- prefix if not using HTTPS
  cookieOptions: {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/",
  },
  size: 64,
  ignoredMethods: ["GET", "HEAD", "OPTIONS"],
  getCsrfTokenFromRequest: (req) => req.headers["x-csrf-token"],
});

// Token generation
const token = generateCsrfToken(req, res);
```

### 3. Key Differences

#### Double-Submit Cookie Pattern

- `csrf-csrf` uses a more modern double-submit cookie pattern
- More secure and doesn't require server-side session storage for CSRF tokens

#### Token Generation

- Old: `req.csrfToken()` method added to request object
- New: `generateCsrfToken(req, res)` function call

#### Session Identifier

- `csrf-csrf` requires a `getSessionIdentifier` function
- Used to tie CSRF tokens to specific sessions for enhanced security
- Falls back to empty string if no session ID available

#### Cookie Naming

- Old: Custom cookie name via `key` option
- New: Uses `__Host-` prefix for enhanced security when HTTPS is enabled
- Note: `__Host-` prefix requires `secure: true` and `path: "/"` - only use with HTTPS
- For development (HTTP), use a regular cookie name without the prefix

#### Error Handling

- Both packages throw errors with `EBADCSRFTOKEN` code
- Existing error handlers remain compatible

### 4. Environment Variables

Add to your `.env` file:

```bash
# CSRF Protection Configuration
CSRF_SECRET=your-secret-here-generate-with-crypto-randomBytes
CSRF_ENABLED=true
```

Generate a secure secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 5. Frontend Changes Required

The frontend needs to send the CSRF token in the `x-csrf-token` header:

```javascript
// Fetch CSRF token
const response = await fetch("/api/v1/csrf-token");
const { token } = await response.json();

// Include in requests
fetch("/api/v1/some-endpoint", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-csrf-token": token,
  },
  body: JSON.stringify(data),
});
```

### 6. Benefits

1. **Active Maintenance**: `csrf-csrf` is actively maintained, unlike the archived `csurf`
2. **Modern Security**: Uses double-submit cookie pattern
3. **Better TypeScript Support**: Built-in TypeScript definitions
4. **Simpler API**: Cleaner, more intuitive API
5. **Enhanced Security**: `__Host-` cookie prefix provides additional protection

### 7. Testing

The migration maintains backward compatibility with existing tests:

- Test environment still uses dummy tokens when `CSRF_ENABLED=false`
- Error codes remain the same (`EBADCSRFTOKEN`)
- Middleware behavior is consistent

### 8. Production Deployment

Before deploying to production:

1. Generate a strong `CSRF_SECRET` and add it to your production environment
2. Set `COOKIE_SECURE=true` for HTTPS environments
3. Update frontend to use the new token header format
4. Test CSRF protection on a staging environment first

## References

- [csrf-csrf GitHub](https://github.com/Psifi-Solutions/csrf-csrf)
- [csurf deprecation notice](https://github.com/expressjs/csurf)
