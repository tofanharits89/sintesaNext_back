-- Migration: Add conversations.last_message_id and backfill
-- Target DB: MySQL/MariaDB
-- Safe (idempotent): checks INFORMATION_SCHEMA before changes

START TRANSACTION;

-- 1) Add new nullable last_message_id column if absent
SET @col_exists := (
  SELECT COUNT(1)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'conversations'
    AND COLUMN_NAME = 'last_message_id'
);

SET @sql := IF(
  @col_exists = 0,
  'ALTER TABLE conversations ADD COLUMN last_message_id CHAR(36) NULL AFTER last_message_at',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 2) Add index on last_message_id if absent
SET @idx_exists := (
  SELECT COUNT(1)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'conversations'
    AND INDEX_NAME = 'idx_conversations_last_message_id'
);

SET @sql := IF(
  @idx_exists = 0,
  'CREATE INDEX idx_conversations_last_message_id ON conversations (last_message_id)',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 3) Best-effort backfill:
--    Set last_message_id and ensure last_message_at matches the latest message's created_at
--    Uses a derived table to compute the latest message per conversation
-- Note: For very large datasets, consider batching by conversation id ranges.
UPDATE conversations c
JOIN (
  SELECT m1.conversation_id, m1.id AS last_id, m1.created_at AS last_created
  FROM messages m1
  JOIN (
    SELECT conversation_id, MAX(created_at) AS max_created
    FROM messages
    GROUP BY conversation_id
  ) mx ON mx.conversation_id = m1.conversation_id AND mx.max_created = m1.created_at
) AS t ON t.conversation_id = c.id
SET
  c.last_message_id = IFNULL(c.last_message_id, t.last_id),
  c.last_message_at = IFNULL(c.last_message_at, t.last_created);

-- 4) Optional: add a foreign key to messages(id) if compatible/desired
--     Guarded and will set to no-op if FK already exists.
--     Comment out if your engine/version doesn't support it.
SET @fk_exists := (
  SELECT COUNT(1)
  FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA = DATABASE()
    AND CONSTRAINT_NAME = 'fk_conversations_last_message'
);

SET @sql := IF(
  @fk_exists = 0,
  'ALTER TABLE conversations
     ADD CONSTRAINT fk_conversations_last_message
     FOREIGN KEY (last_message_id) REFERENCES messages(id)
     ON DELETE SET NULL ON UPDATE CASCADE',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

COMMIT;

-- Notes:
-- - Column is nullable, allowing incremental backfill without blocking writes.
-- - Foreign key is optional; if you prefer no FK for write throughput, remove section (4).