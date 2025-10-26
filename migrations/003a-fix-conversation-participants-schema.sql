-- Fix conversation_participants table schema to match Sequelize model expectations
-- This migration adds the missing id column and joined_at column

-- First, let's backup the existing data
CREATE TEMPORARY TABLE conversation_participants_backup AS 
SELECT * FROM conversation_participants;

-- Drop the existing table
DROP TABLE conversation_participants;

-- Recreate the table with the correct structure
CREATE TABLE conversation_participants (
    id VARCHAR(36) PRIMARY KEY,
    conversation_id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    user_type ENUM('user', 'admin') DEFAULT 'user',
    joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    -- Foreign key constraints
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,

    -- Unique constraint to prevent duplicate participants
    UNIQUE KEY unique_conversation_participant (conversation_id, user_id),

    -- Indexes for performance
    INDEX idx_participants_conversation_id (conversation_id),
    INDEX idx_participants_user_id (user_id),
    INDEX idx_participants_user_type (user_type)
);

-- Restore the data with generated UUIDs for the id column
INSERT INTO conversation_participants (id, conversation_id, user_id, user_type, joined_at, created_at, updated_at)
SELECT 
    UUID() as id,
    conversation_id,
    user_id,
    user_type,
    COALESCE(created_at, NOW()) as joined_at,
    COALESCE(created_at, NOW()) as created_at,
    COALESCE(updated_at, NOW()) as updated_at
FROM conversation_participants_backup;

-- Drop the temporary backup table
DROP TEMPORARY TABLE conversation_participants_backup;

-- Verify the structure
SELECT 'conversation_participants table structure fixed' as status;
DESCRIBE conversation_participants;
