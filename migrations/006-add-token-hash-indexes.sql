-- Add optimized indexes for token_hash based session lookups
-- This migration safely adds indexes without errors if they already exist

START TRANSACTION;

-- Drop indexes if they exist, then recreate them (safe approach)
DROP INDEX IF EXISTS idx_sessions_token_hash ON sessions;
DROP INDEX IF EXISTS idx_sessions_refresh_token_hash ON sessions;
DROP INDEX IF EXISTS idx_sessions_active_hash ON sessions;
DROP INDEX IF EXISTS idx_sessions_refresh_active_hash ON sessions;
DROP INDEX IF EXISTS idx_sessions_expires_at ON sessions;

-- Create optimized indexes for hash-based lookups
CREATE INDEX idx_sessions_token_hash ON sessions (token_hash);
CREATE INDEX idx_sessions_refresh_token_hash ON sessions (refresh_token_hash);

-- Create composite indexes for active sessions with expiration check
CREATE INDEX idx_sessions_active_hash ON sessions (token_hash, is_active, expires_at);
CREATE INDEX idx_sessions_refresh_active_hash ON sessions (refresh_token_hash, is_active, expires_at);

-- Create index for session cleanup (expired sessions)
CREATE INDEX idx_sessions_expires_at ON sessions (expires_at, is_active);

COMMIT;

-- Performance Notes:
-- - These indexes optimize the SessionService.getSessionByToken() method
-- - Composite indexes support efficient session validation queries
-- - expires_at index helps with session cleanup operations
-- - DROP IF EXISTS ensures no errors if indexes don't exist yet