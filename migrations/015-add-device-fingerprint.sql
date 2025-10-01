-- Migration: Add device fingerprint column to sessions table
-- Purpose: Enable device binding to prevent cross-device session sharing
-- Date: 2024-12-29

-- Add device_fingerprint column to sessions table
ALTER TABLE sessions 
ADD COLUMN device_fingerprint VARCHAR(32) NULL 
COMMENT 'SHA256 hash of IP+UserAgent for device binding (first 32 chars)';

-- Add index for device fingerprint lookups
CREATE INDEX idx_sessions_device_fingerprint ON sessions(device_fingerprint);

-- Add composite index for user_id + device_fingerprint for efficient queries
CREATE INDEX idx_sessions_user_device ON sessions(user_id, device_fingerprint);

-- Update existing active sessions to have NULL device_fingerprint
-- This will allow them to continue working but new logins will have fingerprints
UPDATE sessions 
SET device_fingerprint = NULL 
WHERE device_fingerprint IS NULL;

-- Add comment to table
ALTER TABLE sessions COMMENT = 'User sessions with device fingerprint binding for security';