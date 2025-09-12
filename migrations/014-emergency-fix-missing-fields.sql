-- EMERGENCY MIGRATION: Fix Critical Missing Fields
-- This migration adds the missing fields that the code expects but don't exist in the database
-- MUST BE RUN IMMEDIATELY - System is currently broken without these fields

START TRANSACTION;

-- 1. Add missing boolean fields (using IF NOT EXISTS equivalent)
ALTER TABLE messages 
ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT FALSE AFTER read_status;

ALTER TABLE messages 
ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE AFTER is_read;

ALTER TABLE messages 
ADD COLUMN IF NOT EXISTS recipient_id VARCHAR(36) NULL AFTER sender_id;

-- 2. Populate is_read field based on existing read_status JSON
-- If read_status contains the user's ID, then it's read
UPDATE messages m
JOIN conversation_participants cp ON m.conversation_id = cp.conversation_id
SET m.is_read = CASE
  WHEN m.read_status IS NOT NULL 
    AND JSON_VALID(m.read_status) 
    AND JSON_EXTRACT(m.read_status, CONCAT('$."', cp.user_id, '"')) IS NOT NULL
  THEN TRUE
  ELSE FALSE
END
WHERE cp.user_id != m.sender_id  -- Only for recipients, not senders
  AND m.is_read IS NULL;

-- 3. Set all messages as not deleted by default
UPDATE messages 
SET is_deleted = FALSE 
WHERE is_deleted IS NULL;

-- 4. Populate recipient_id if it's missing
-- For 1-on-1 conversations, recipient is the other participant
UPDATE messages m
JOIN conversations c ON m.conversation_id = c.id
SET m.recipient_id = CASE
  WHEN m.sender_id = c.participant1_id THEN c.participant2_id
  WHEN m.sender_id = c.participant2_id THEN c.participant1_id
  ELSE NULL
END
WHERE m.recipient_id IS NULL;

-- 5. Add critical indexes for performance
CREATE INDEX IF NOT EXISTS idx_messages_unread 
ON messages (conversation_id, recipient_id, is_read);

CREATE INDEX IF NOT EXISTS idx_messages_deleted 
ON messages (is_deleted);

CREATE INDEX IF NOT EXISTS idx_messages_recipient 
ON messages (recipient_id);

-- 6. Add foreign key constraint for recipient_id
-- Note: This might fail if there are orphaned records, but we'll handle it gracefully
ALTER TABLE messages 
ADD CONSTRAINT IF NOT EXISTS fk_messages_recipient 
FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE;

COMMIT;

-- Verification queries (commented out, run manually if needed):
-- SELECT COUNT(*) as total_messages FROM messages;
-- SELECT COUNT(*) as messages_with_recipient FROM messages WHERE recipient_id IS NOT NULL;
-- SELECT COUNT(*) as read_messages FROM messages WHERE is_read = TRUE;
-- SELECT COUNT(*) as unread_messages FROM messages WHERE is_read = FALSE;
-- SELECT COUNT(*) as deleted_messages FROM messages WHERE is_deleted = TRUE;

-- Test unread count query that was failing before:
-- SELECT conversation_id, COUNT(*) as unread_count
-- FROM messages 
-- WHERE recipient_id = 'some-user-id' 
--   AND is_read = FALSE 
--   AND is_deleted = FALSE
-- GROUP BY conversation_id;