-- Drop Messaging Tables Script
-- This script removes all messaging-related database tables

-- Disable foreign key checks temporarily
SET FOREIGN_KEY_CHECKS = 0;

-- Drop messaging tables in correct order (child tables first)
DROP TABLE IF EXISTS message_status;
DROP TABLE IF EXISTS messages;
DROP TABLE IF EXISTS conversations;

-- Re-enable foreign key checks
SET FOREIGN_KEY_CHECKS = 1;

-- Verify tables are dropped
SHOW TABLES LIKE '%message%';
SHOW TABLES LIKE '%conversation%';
