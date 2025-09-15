-- Add indexes to speed up session lookups by token_hash and refresh_token_hash
-- Updated to use hash columns instead of raw token columns

START TRANSACTION;

-- Token hash index (full column since it's CHAR(64))
CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions (token_hash);

-- Refresh token hash index (full column since it's CHAR(64))
CREATE INDEX IF NOT EXISTS idx_sessions_refresh_token_hash ON sessions (refresh_token_hash);

COMMIT;

