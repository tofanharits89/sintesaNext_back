-- Migration: Convert messages.read_status/opened_status/delivered_status from TEXT to JSON (no DELIMITER; mysql2-compatible)
-- Target DB: MySQL 5.7+/MariaDB 10.2.7+ (JSON support)
-- Strategy:
--   1) Conditionally add JSON columns alongside existing TEXT columns (no stored procedures)
--   2) Populate JSON columns from TEXT, handling null/empty/double-encoded
--   3) Conditionally drop old TEXT columns
--   4) Conditionally rename JSON columns to original names
-- Idempotent: guarded via INFORMATION_SCHEMA checks and dynamic SQL

START TRANSACTION;

-- 1) Add temporary JSON columns if they do not exist
SET @exists := (
  SELECT COUNT(1)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'messages'
    AND COLUMN_NAME = 'read_status_json'
);
SET @sql := IF(
  @exists = 0,
  'ALTER TABLE messages ADD COLUMN read_status_json JSON NULL AFTER `timestamp`',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @exists := (
  SELECT COUNT(1)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'messages'
    AND COLUMN_NAME = 'opened_status_json'
);
SET @sql := IF(
  @exists = 0,
  'ALTER TABLE messages ADD COLUMN opened_status_json JSON NULL AFTER read_status_json',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @exists := (
  SELECT COUNT(1)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'messages'
    AND COLUMN_NAME = 'delivered_status_json'
);
SET @sql := IF(
  @exists = 0,
  'ALTER TABLE messages ADD COLUMN delivered_status_json JSON NULL AFTER opened_status_json',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 2) Populate JSON columns best-effort (only where NULL)
UPDATE messages
SET read_status_json =
  CASE
    WHEN read_status IS NULL OR read_status = '' THEN JSON_OBJECT()
    WHEN JSON_VALID(read_status) THEN CAST(read_status AS JSON)
    WHEN JSON_VALID(JSON_UNQUOTE(read_status)) THEN CAST(JSON_UNQUOTE(read_status) AS JSON)
    ELSE JSON_OBJECT()
  END
WHERE read_status_json IS NULL;

UPDATE messages
SET opened_status_json =
  CASE
    WHEN opened_status IS NULL OR opened_status = '' THEN JSON_OBJECT()
    WHEN JSON_VALID(opened_status) THEN CAST(opened_status AS JSON)
    WHEN JSON_VALID(JSON_UNQUOTE(opened_status)) THEN CAST(JSON_UNQUOTE(opened_status) AS JSON)
    ELSE JSON_OBJECT()
  END
WHERE opened_status_json IS NULL;

UPDATE messages
SET delivered_status_json =
  CASE
    WHEN delivered_status IS NULL OR delivered_status = '' THEN JSON_OBJECT()
    WHEN JSON_VALID(delivered_status) THEN CAST(delivered_status AS JSON)
    WHEN JSON_VALID(JSON_UNQUOTE(delivered_status)) THEN CAST(JSON_UNQUOTE(delivered_status) AS JSON)
    ELSE JSON_OBJECT()
  END
WHERE delivered_status_json IS NULL;

-- 3) Drop old TEXT columns if they exist and are not already JSON type
SET @exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'read_status' AND DATA_TYPE <> 'json'
);
SET @sql := IF(@exists > 0, 'ALTER TABLE messages DROP COLUMN read_status', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'opened_status' AND DATA_TYPE <> 'json'
);
SET @sql := IF(@exists > 0, 'ALTER TABLE messages DROP COLUMN opened_status', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'delivered_status' AND DATA_TYPE <> 'json'
);
SET @sql := IF(@exists > 0, 'ALTER TABLE messages DROP COLUMN delivered_status', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 4) Rename *_json columns to original names if originals are absent
SET @exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'read_status'
);
SET @sql := IF(@exists = 0, 'ALTER TABLE messages CHANGE read_status_json read_status JSON NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'opened_status'
);
SET @sql := IF(@exists = 0, 'ALTER TABLE messages CHANGE opened_status_json opened_status JSON NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'delivered_status'
);
SET @sql := IF(@exists = 0, 'ALTER TABLE messages CHANGE delivered_status_json delivered_status JSON NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

COMMIT;

-- Notes:
-- - This version avoids DELIMITER and stored procedures, compatible with mysql2 multipleStatements.
-- - For very large messages table, consider batching the UPDATEs by id ranges.