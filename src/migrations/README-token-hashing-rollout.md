# Token Hashing Rollout Plan (Sessions)

This folder documents the staged rollout to migrate sessions from storing raw tokens to storing only SHA-256 token hashes.

## Target Schema (Sessions)

- token_hash CHAR(64) NULL (indexed)
- refresh_token_hash CHAR(64) NULL (indexed)
- Eventually drop raw `token` and `refresh_token` (post-cutover)

## MySQL Migration Snippets

1. Add hash columns and indexes

```sql
ALTER TABLE sessions ADD COLUMN token_hash CHAR(64) NULL AFTER refresh_token;
ALTER TABLE sessions ADD COLUMN refresh_token_hash CHAR(64) NULL AFTER token_hash;
CREATE INDEX idx_sessions_token_hash ON sessions (token_hash);
CREATE INDEX idx_sessions_refresh_token_hash ON sessions (refresh_token_hash);
```

2. Backfill existing rows (run once)

```sql
UPDATE sessions SET token_hash = SHA2(token, 256) WHERE token IS NOT NULL AND token_hash IS NULL;
UPDATE sessions SET refresh_token_hash = SHA2(refresh_token, 256) WHERE refresh_token IS NOT NULL AND refresh_token_hash IS NULL;
```

3. Cutover (after code deployed and verified)

- Ensure code reads/writes hash fields (already implemented)
- Optional: begin writing only hashes by removing raw token writes
- After a grace period, drop raw columns:

```sql
ALTER TABLE sessions DROP COLUMN token;
ALTER TABLE sessions DROP COLUMN refresh_token;
```

## Operational Notes

- No Redis is required. Caching continues to use in-memory NodeCache.
- Ensure backups and maintenance window before dropping raw columns.
- Monitor for cache misses and DB query patterns post-migration.
