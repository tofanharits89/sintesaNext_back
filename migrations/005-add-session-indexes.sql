-- Add indexes to speed up session lookups by token and refresh token
-- Safe for MySQL/utf8mb4 by using prefix indexes due to long VARCHAR columns

START TRANSACTION;

-- Token index (prefix to avoid very large index)
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions (token(255));

-- Refresh token index (prefix)
CREATE INDEX IF NOT EXISTS idx_sessions_refresh_token ON sessions (refresh_token(255));

COMMIT;

