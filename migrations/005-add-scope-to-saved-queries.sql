-- Migration: Add scope column and unique constraint per scope for saved_queries
-- Purpose: Enforce per-page isolation of saved queries (belanja, tematik, etc.)

START TRANSACTION;

-- 1) Add scope column with default 'general' if it doesn't exist yet
ALTER TABLE saved_queries
  ADD COLUMN IF NOT EXISTS scope VARCHAR(32) NOT NULL DEFAULT 'general' COMMENT 'Scope of the query: belanja, tematik, general, etc.';

-- 2) Optional index for filtering by scope
CREATE INDEX IF NOT EXISTS idx_saved_queries_scope ON saved_queries(scope);

-- 3) Replace unique constraint (user_id, name) with (user_id, scope, name)
--    so users can have the same query name in different pages/scopes
ALTER TABLE saved_queries DROP INDEX unique_user_query_name;
CREATE UNIQUE INDEX unique_user_scope_query_name ON saved_queries(user_id, scope, name);

COMMIT;

