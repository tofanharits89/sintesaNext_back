-- Add opened_status field to messages table
-- This field tracks when messages are opened (viewed) by recipients

ALTER TABLE messages 
ADD COLUMN IF NOT EXISTS opened_status TEXT DEFAULT '{}' 
COMMENT 'Stores opened status per participant as JSON string: {userId: timestamp}';

-- Add index for performance on opened_status queries
CREATE INDEX IF NOT EXISTS idx_messages_opened_status ON messages(opened_status);
