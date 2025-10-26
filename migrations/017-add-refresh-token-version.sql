-- Migration: Add refresh_token_version to sessions table
-- Date: 2025-10-26
-- Purpose: Implement token versioning to prevent old refresh token reuse

-- Add refresh_token_version column if it doesn't exist
DO $$
BEGIN
    -- Add the column
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_name = 'sessions'
        AND column_name = 'refresh_token_version'
    ) THEN
        ALTER TABLE sessions
        ADD COLUMN refresh_token_version INTEGER NOT NULL DEFAULT 1;

        -- Add comment
        COMMENT ON COLUMN sessions.refresh_token_version IS
            'Increments with each refresh to prevent old token reuse';
    END IF;

    -- Create index on refresh_token_version for performance
    IF NOT EXISTS (
        SELECT 1
        FROM pg_indexes
        WHERE tablename = 'sessions'
        AND indexname = 'idx_sessions_refresh_token_version'
    ) THEN
        CREATE INDEX idx_sessions_refresh_token_version
        ON sessions(refresh_token_version);
    END IF;
END $$;

-- Backfill existing sessions with version 1 (for sessions that don't have it)
UPDATE sessions
SET refresh_token_version = 1
WHERE refresh_token_version IS NULL OR refresh_token_version = 0;
