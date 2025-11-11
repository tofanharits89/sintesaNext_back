-- Migration: Add CSRF Token Version
-- Description: Add csrfTokenVersion field to sessions table to prevent race conditions
-- Created: 2025-11-10

-- Add the csrfTokenVersion column (with quotes to preserve case)
ALTER TABLE sessions
ADD COLUMN "csrfTokenVersion" INTEGER NOT NULL DEFAULT 1;

-- Add comment
COMMENT ON COLUMN sessions."csrfTokenVersion" IS 'CSRF token version to prevent race conditions';

-- Create index on csrfTokenVersion for better query performance
CREATE INDEX IF NOT EXISTS idx_sessions_csrf_token_version ON sessions ("csrfTokenVersion");

-- Update existing sessions to have version 1 (default value will be set automatically)
-- No data migration needed as default value is already set
