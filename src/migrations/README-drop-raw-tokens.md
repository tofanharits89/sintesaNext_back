# Drop Raw Token Columns (Sessions)

Preconditions:

- Application deployed with hash-based reads and writes
- Cached sessions stable; monitoring shows no use of raw token lookups

Steps:

1. Stop writing raw token columns (already done in code)
2. Optional: Back up `sessions` table
3. Drop raw columns after grace period

SQL:

```sql
ALTER TABLE sessions DROP COLUMN token;
ALTER TABLE sessions DROP COLUMN refresh_token;
```

Rollback plan:

- Restore from backup if issues arise
- Alternatively, re-add columns and revert code to write raw tokens
