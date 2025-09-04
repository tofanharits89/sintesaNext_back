-- Migration: Add unread_counters table for denormalized unread counts
-- Creates a per-(conversation_id, user_id) unread counter for fast badge queries

START TRANSACTION;

CREATE TABLE IF NOT EXISTS unread_counters (
  id CHAR(36) NOT NULL,
  conversation_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  unread_count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_unread_conv_user (conversation_id, user_id),
  KEY idx_unread_user (user_id),
  CONSTRAINT fk_unread_conversation FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_unread_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

COMMIT;
