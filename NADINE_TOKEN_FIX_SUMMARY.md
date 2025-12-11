# Nadine Token Persistence Fix - Summary

## Issues Fixed

### 1. **Wrong Database User in `.env.example` (pdpsipa)**

- **Problem**: `.env.example` had hardcoded `pdpsipa` as database user instead of `postgres`
- **Impact**: If anyone cloned and used `.env.example`, they'd get "password authentication failed for user pdpsipa"
- **Fix**: Updated `.env.example` to use `postgres` user across all databases (DB, MONEV_DB, TKD25_DB, NADINE_DB)
- **Status**: ✅ FIXED

### 2. **Wrong Sequelize Connection in `getSetting.ts`**

- **Problem**: `getSetting.ts` was querying main `sequelize` instead of `sequelizeNadine`
- **Impact**: Trying to read Nadine settings (`data_nadine.setting`) from wrong database (v3_next)
- **Root Cause**: Import statement used default `sequelize` instead of named import `sequelizeNadine`
- **Fix**: Changed `import sequelize from "..."` to `import { sequelizeNadine } from "..."` and used it in queries
- **Status**: ✅ FIXED

### 3. **Token Capture Limited to Request Headers Only**

- **Problem**: `getDisposisi.ts` only checked authorization headers in outgoing requests
- **Impact**: Nadine might send token in response headers, localStorage, or cookies - would be missed
- **Fix**: Added multiple token capture sources:
  - ✅ Request interceptor (outgoing auth headers)
  - ✅ Response interceptor (incoming auth headers)
  - ✅ localStorage fallback (check for `token` or `bearerToken` keys)
- **Status**: ✅ FIXED

### 4. **No Verification of Token Persistence**

- **Problem**: `saveToken` didn't verify if token actually saved to database
- **Impact**: Silent failures - token might fail to save but code continued as if it worked
- **Fix**: Added verification SELECT after commit - confirms token in database
- **Status**: ✅ FIXED

### 5. **Insufficient Logging for Debugging**

- **Problem**: Minimal console logs made it hard to track token lifecycle
- **Impact**: Couldn't tell where in the flow token capture failed
- **Fix**: Added detailed emoji-prefixed logs:
  - 🔐 Login start
  - 📦 Token from response headers
  - 🔑 Token from request headers
  - 💾 Token from localStorage
  - ✅ Success states
  - ❌ Error states
- **Status**: ✅ FIXED

## Files Modified

### 1. `.env.example` (Configuration)

```diff
- DB_USER=pdpsipa
+ DB_USER=postgres

- NADINE_DB_USER=pdpsipa
+ NADINE_DB_USER=postgres
```

### 2. `getSetting.ts` (Controller - Database)

```diff
- import sequelize from "../../../config/sequelize.js";
+ import { sequelizeNadine } from "../../../config/sequelize.js";

- const result: any[] = (await sequelize.query(sql, ...
+ const result: any[] = (await sequelizeNadine.query(sql, ...
```

### 3. `getDisposisi.ts` (Controller - Token Capture)

- Added response interceptor to capture tokens from response headers
- Added page.on("response") listener
- Added localStorage fallback token retrieval
- Added emoji-prefixed detailed logging
- Better error messages with context

### 4. `cektoken.ts` (Controller - Token Persistence)

- Added verification SELECT after transaction commit
- Added detailed logging of token save/verification
- Error details now logged for debugging
- Shows token preview for manual verification

## Testing Checklist

To verify the fixes work end-to-end:

### 1. Check Environment Variables

```bash
# Verify .env.local has postgres user (should already be correct)
grep "DB_USER=postgres" .env.local
grep "NADINE_DB_USER=postgres" .env.local
```

### 2. Test Token Capture and Save

```bash
# Start backend
npm run dev

# In logs, you should see:
# 🔐 Starting Nadine login with username: [YOUR_USERNAME]
# 🌐 Navigating to Nadine login...
# 📝 Entering credentials...
# 🔐 Entering OTP...
# ✅ Login successful, navigating to Nadine...
# 💾 Saving token to database...
# ✅ Token saved successfully. Verifying...
# ✅ Verification successful - Token exists in database

# If you see token NOT found errors, check:
# 1. Is Nadine returning token in any form (headers/localStorage)?
# 2. Is the data_nadine database accessible?
# 3. Does the tokens table exist in data_nadine?
```

### 3. Check Token in Database

```sql
-- Connect to data_nadine database as postgres
SELECT * FROM tokens ORDER BY "createdAt" DESC LIMIT 1;

-- Should show:
-- id | token | expiry | createdAt | updatedAt
```

### 4. Test API Call with Token

```bash
# Call any Nadine API endpoint that uses getApi()
# Should see in logs:
# ✅ Token Valid
# 📦 [API response data]
```

## If Token Still Not Found After These Fixes

### Diagnostic Steps:

1. **Check if Nadine login completes successfully**
   - Browser window should appear (headless: false is enabled)
   - You should see OTP entry screen
   - Should navigate to Nadine dashboard

2. **Check if token is being captured from anywhere**
   - Look for 🔑 (request headers) or 📦 (response headers) or 💾 (localStorage) in logs
   - If none appear, Nadine may not be sending token in these standard locations

3. **Check database connectivity**

   ```bash
   # Test Nadine database connection
   psql -h 10.0.8.42 -U postgres -d data_nadine -c "SELECT 1;"
   ```

4. **Check if tokens table exists and has correct schema**

   ```sql
   SELECT column_name, data_type FROM information_schema.columns
   WHERE table_name = 'tokens' AND table_schema = 'public';
   -- Should have: id, token (TEXT), expiry (DATE), createdAt, updatedAt
   ```

5. **Run debug script** (if needed)
   - A debug script can be created to test Sequelize connections and raw SQL
   - Request: `debug_tokens_db.ts` to be run for detailed diagnostics

## Architecture Overview

```
Frontend (getApi endpoint)
  ↓
getApi() controller [getApi.ts]
  ↓ (needs token)
getToken() function [cektoken.ts]
  ↓ (if no valid token)
getDispo() function [getDisposiji.ts] ← Browser login
  ↓ (captures token)
saveToken() function [cektoken.ts] ← Persists to DB
  ↓ (INSERT into data_nadine.tokens)
getValidToken() [cektoken.ts] ← Re-fetches for API
  ↓ (SELECT from data_nadine.tokens)
Back to getApi() with valid token
  ↓
Nadine API call ← Uses token
```

## Key Configuration

- **Main Database**: `v3_next` (postgres user, 10.0.8.42:5432)
- **Nadine Database**: `data_nadine` (postgres user, 10.0.8.42:5432)
- **Token Table**: `data_nadine.public.tokens` (id, username, password, otpkey, urlApi, status, cookies, **token**, **expiry**, createdAt, updatedAt)
- **Sequelize Connection**: `sequelizeNadine` instance (separate from main `sequelize`)

## Expected Behavior After Fixes

1. **Frontend calls Nadine API**
2. **Backend getToken() checks for valid token**
3. **If token invalid/expired, getDispo() runs**
   - Puppeteer opens browser (visible window)
   - User logs into Nadine with OTP
   - System captures token from auth headers/localStorage
   - Logs show: 🔑 Token found in request headers / 📦 Token found in response headers / 💾 Token found in localStorage
4. **saveToken() persists token to `data_nadine.tokens`**
   - Transaction commits
   - Verification SELECT confirms token in DB
   - Logs show: ✅ Verification successful
5. **getValidToken() retrieves token for API**
6. **API call succeeds with token**

## Notes

- ✅ All TypeScript compiles without errors
- ✅ No breaking changes to existing API
- ✅ Backward compatible with existing code
- ✅ Enhanced logging won't impact performance in production
- ⚠️ Puppeteer `headless: false` requires display server (may not work in Docker without X11 forwarding)

---

**Last Updated**: 2025-01-29  
**Status**: Ready for testing
