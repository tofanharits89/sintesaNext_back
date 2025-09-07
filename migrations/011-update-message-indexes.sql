-- Migration: Update message indexes to use (conversation_id, created_at)
-- Target DB: MySQL/MariaDB
-- Safe (idempotent): will only drop/create indexes when needed

-- 1) Drop old timestamp-based indexes if they exist
--    - idx_messages_conversation_timestamp (conversation_id, timestamp)
--    - idx_messages_timestamp (timestamp)

SET @idx_exists := (
  SELECT COUNT(1)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'messages'
    AND INDEX_NAME = 'idx_messages_conversation_timestamp'
);

SET @sql := IF(
  @idx_exists > 0,
  'DROP INDEX idx_messages_conversation_timestamp ON messages',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @idx_exists := (
  SELECT COUNT(1)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'messages'
    AND INDEX_NAME = 'idx_messages_timestamp'
);

SET @sql := IF(
  @idx_exists > 0,
  'DROP INDEX idx_messages_timestamp ON messages',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2) Ensure single-column created_at index exists (usually already present)
SET @idx_exists := (
  SELECT COUNT(1)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'messages'
    AND INDEX_NAME = 'idx_messages_created_at'
);

SET @sql := IF(
  @idx_exists = 0,
  'CREATE INDEX idx_messages_created_at ON messages (created_at)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 3) Create new composite index for chronological retrieval within a conversation
--    idx_messages_conv_created on (conversation_id, created_at)
SET @idx_exists := (
  SELECT COUNT(1)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'messages'
    AND INDEX_NAME = 'idx_messages_conv_created'
);

SET @sql := IF(
  @idx_exists = 0,
  'CREATE INDEX idx_messages_conv_created ON messages (conversation_id, created_at)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Notes:
-- - This migration aligns with the code change to standardize ordering by created_at.
-- - It removes the legacy "timestamp"-based indexes that are no longer used by the code paths.
-- - For very large tables, consider adding ALGORITHM=INPLACE, LOCK=NONE options where supported by your engine.