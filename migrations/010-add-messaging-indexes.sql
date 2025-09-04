-- Migration: Add helpful indexes for messaging performance

START TRANSACTION;

-- ConversationParticipant indexes for fast membership lookups
CREATE INDEX IF NOT EXISTS idx_cp_user_conv ON conversation_participants (user_id, conversation_id);

-- Messages indexes for conversation pagination and recipient filters
CREATE INDEX IF NOT EXISTS idx_msg_conv_created ON messages (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_msg_recipient_created ON messages (recipient_id, created_at);

-- Conversations index for ordering by last message timestamp
CREATE INDEX IF NOT EXISTS idx_conv_last_msg_at ON conversations (last_message_at);

COMMIT;
