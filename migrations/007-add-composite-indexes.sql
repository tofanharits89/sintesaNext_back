-- Add missing composite indexes for optimized session queries
-- Only adds the missing performance indexes identified in schema check

START TRANSACTION;

-- Add composite index for active sessions with token_hash and expiration check
-- This optimizes: SELECT * FROM sessions WHERE token_hash = ? AND is_active = 1 AND expires_at > NOW()
CREATE INDEX idx_sessions_active_hash ON sessions (token_hash, is_active, expires_at);

-- Add composite index for active sessions with refresh_token_hash and expiration check  
-- This optimizes: SELECT * FROM sessions WHERE refresh_token_hash = ? AND is_active = 1 AND expires_at > NOW()
CREATE INDEX idx_sessions_refresh_active_hash ON sessions (refresh_token_hash, is_active, expires_at);

-- Add index for session cleanup operations (expired sessions)
-- This optimizes: DELETE FROM sessions WHERE expires_at < NOW() OR is_active = 0
CREATE INDEX idx_sessions_expires_at ON sessions (expires_at, is_active);

COMMIT;

-- Performance Notes:
-- - These composite indexes significantly improve SessionService.getSessionByToken() performance
-- - The (token_hash, is_active, expires_at) index covers the most common session validation query
-- - The expires_at index helps with automated session cleanup operations
-- - All indexes are safe to add as they don't conflict with existing ones