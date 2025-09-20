# Testing Cache Behavior in Jest

This document explains why API response caching is disabled during test runs and how to work with caching in tests without affecting production behavior.

## Summary

- In `src/app.ts`, the API cache middleware `apiCache()` is applied only when `NODE_ENV !== "test"`.
- This ensures tests that mutate data (create, update, delete) and then immediately read it back are not served stale responses from cache.
- Production and development environments keep caching enabled for performance; this is a test-only guard.

```ts
// src/app.ts
if (NODE_ENV !== "test") {
  app.use(API_PREFIX, apiCache());
}
```

## Why this guard exists

- Suites under `tests/` and `src/**/__tests__/` often assert fresh state immediately after mutations.
- API response caching can cause flaky results, e.g.:
  - Stats endpoints returning old counts after deletes
  - GET-by-id returning a previously-cached record after deletion
- Disabling cache in tests removes this source of flakiness without changing production behavior.

## How to test with caching intentionally

If a specific test needs to exercise caching behavior:

1. Mount cache middleware inside the test harness app instance instead of relying on the global app.
   ```ts
   // Example inside a test file
   import express from 'express';
   import { apiCache } from '../../src/middleware/cacheMiddleware';
   import routes from '../../src/routes/someRoutes';

   const app = express();
   app.use('/api/v1', apiCache());
   app.use('/api/v1/some', routes);
   ```

2. Alternatively, test the cache module in isolation (unit tests) by mocking `NodeCache`.

## Local development tips

- To simulate production-like caching while running locally, run the server normally (not via Jest) with `NODE_ENV=development`.
- The cache guard only affects `NODE_ENV === "test"`.

## Notes

- This change is test-only and does not alter runtime behavior in production or dev.
- The guard was added to resolve flakiness in suites validating:
  - `saved-queries` CRUD + stats
  - Post-deletion reads returning 404
  - Dashboard and analytics endpoints that aggregate counts
