-- Real-time Messaging System Database Migration
-- Creates tables for conversations, enhanced messages, and message status

-- Create conversations table
CREATE TABLE IF NOT EXISTS conversations (
    id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
    participant1_id VARCHAR(36) NOT NULL,
    participant2_id VARCHAR(36) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    last_message_id VARCHAR(36),
    FOREIGN KEY (participant1_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (participant2_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY unique_participants (LEAST(participant1_id, participant2_id), GREATEST(participant1_id, participant2_id))
);

-- Create message_status table for tracking message delivery and read status
CREATE TABLE IF NOT EXISTS message_status (
    id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
    message_id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    status ENUM('sent', 'delivered', 'read') NOT NULL,
    status_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY unique_message_user_status (message_id, user_id, status)
);

-- Add new columns to existing messages table for real-time messaging
ALTER TABLE messages 
ADD COLUMN IF NOT EXISTS conversation_id VARCHAR(36) NULL,
ADD COLUMN IF NOT EXISTS type ENUM('text', 'file', 'system') DEFAULT 'text',
ADD COLUMN IF NOT EXISTS reply_to_id VARCHAR(36) NULL,
ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;

-- Add foreign key constraints for new columns
ALTER TABLE messages 
ADD CONSTRAINT fk_messages_conversation 
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
ADD CONSTRAINT fk_messages_reply_to 
    FOREIGN KEY (reply_to_id) REFERENCES messages(id) ON DELETE SET NULL;

-- Add only essential performance indexes to stay under MySQL's 64 index limit
-- Foreign key constraints automatically create indexes for conversation_id, sender_id, recipient_id
-- Keep only the most critical composite index for message retrieval
CREATE INDEX IF NOT EXISTS idx_messages_conversation_created ON messages(conversation_id, created_at DESC);
-- Removed other indexes to prevent "Too many keys specified; max 64 keys allowed" error

-- Insert sample data for testing
INSERT IGNORE INTO conversations (id, participant1_id, participant2_id) 
SELECT 
    'conv-sample-001' as id,
    u1.id as participant1_id,
    u2.id as participant2_id
FROM users u1, users u2 
WHERE u1.username = 'superadmin' AND u2.username = 'coadmin'
LIMIT 1;

-- Insert sample messages for testing
INSERT IGNORE INTO messages (id, conversation_id, sender_id, recipient_id, subject, content, type)
SELECT 
    'msg-sample-001' as id,
    'conv-sample-001' as conversation_id,
    u1.id as sender_id,
    u2.id as recipient_id,
    'Welcome to Real-time Messaging' as subject,
    'Hello! This is a test message for the new real-time messaging system.' as content,
    'text' as type
FROM users u1, users u2 
WHERE u1.username = 'superadmin' AND u2.username = 'coadmin'
LIMIT 1;

-- Insert sample message status
INSERT IGNORE INTO message_status (message_id, user_id, status)
SELECT 
    'msg-sample-001' as message_id,
    u.id as user_id,
    'delivered' as status
FROM users u 
WHERE u.username = 'coadmin'
LIMIT 1;

COMMIT;