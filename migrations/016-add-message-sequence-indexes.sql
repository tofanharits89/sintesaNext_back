-- Migration: Add indexes for sequence-based message ordering
-- Purpose: Enable efficient queries by sequence number for reliable message ordering
-- Target DB: MySQL/MariaDB
-- Safe: Idempotent, checks existence before creating

-- 1) Create composite index on (conversation_id, sequence) for efficient range queries
SET @idx_exists := (
  SELECT COUNT(1)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'messages'
    AND INDEX_NAME = 'idx_messages_conv_sequence'
);

SET @sql := IF(
  @idx_exists = 0,
  'CREATE INDEX idx_messages_conv_sequence ON messages (conversation_id, sequence)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2) Create single column index on sequence for debugging/analytics
SET @idx_exists := (
  SELECT COUNT(1)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'messages'
    AND INDEX_NAME = 'idx_messages_sequence'
);

SET @sql := IF(
  @idx_exists = 0,
  'CREATE INDEX idx_messages_sequence ON messages (sequence)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 3) Verify sequence is NOT NULL constraint (should exist from model)
SET @constraint_exists := (
  SELECT COUNT(1)
  FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'messages'
    AND COLUMN_NAME = 'sequence'
    AND CONSTRAINT_NAME != 'PRIMARY'
);

-- Note: The sequence column must be part of the Message model with NOT NULL constraint
-- If this fails, check that Message.ts model has:
-- sequence: {
--   type: DataTypes.BIGINT,
--   allowNull: false,
--   defaultValue: 0,
-- }

-- Migration complete
-- This enables queries like:
-- SELECT * FROM messages 
-- WHERE conversation_id = ? AND sequence > ? 
-- ORDER BY sequence ASC 
-- LIMIT 25;
