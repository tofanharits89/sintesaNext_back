-- Migration: Add allow_multi_session column to users table
ALTER TABLE users ADD COLUMN IF NOT EXISTS allow_multi_session BOOLEAN DEFAULT false NOT NULL;
