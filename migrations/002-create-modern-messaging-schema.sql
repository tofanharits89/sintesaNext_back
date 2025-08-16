-- Modern Messaging System Database Schema
-- Creates a clean, scalable messaging system with proper relationships

-- Create conversations table
CREATE TABLE IF NOT EXISTS conversations (
    id VARCHAR(36) PRIMARY KEY,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    last_message_at TIMESTAMP NULL,

    -- Indexes for performance
    INDEX idx_conversations_last_message_at (last_message_at),
    INDEX idx_conversations_created_at (created_at)
);

-- Create messages table
CREATE TABLE IF NOT EXISTS messages (
    id VARCHAR(36) PRIMARY KEY,
    conversation_id VARCHAR(36) NOT NULL,
    sender_id VARCHAR(36) NOT NULL,
    sender_type ENUM('user', 'admin') DEFAULT 'user',
    content TEXT NOT NULL,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    read_status TEXT DEFAULT '{}',

    -- Foreign key constraints
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,

    -- Indexes for performance
    INDEX idx_messages_conversation_id (conversation_id),
    INDEX idx_messages_sender_id (sender_id),
    INDEX idx_messages_timestamp (timestamp),
    INDEX idx_messages_conversation_timestamp (conversation_id, timestamp)
);

-- Create conversation_participants table
CREATE TABLE IF NOT EXISTS conversation_participants (
    id VARCHAR(36) PRIMARY KEY,
    conversation_id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    user_type ENUM('user', 'admin') DEFAULT 'user',
    joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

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

-- Note: Triggers will be handled by application logic for better control

-- Verify tables are created
SHOW TABLES LIKE '%conversation%';
SHOW TABLES LIKE '%message%';
