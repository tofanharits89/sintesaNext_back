import { Request, Response } from "express";

/**
 * Shared types and interfaces for Session Management
 */

/**
 * Configuration constants for session recovery
 */
export interface RecoveryConfig {
  lockTTL: number;
  retryDelay: number;
  maxRetries: number;
}

/**
 * Context required for session recovery operations
 */
export interface RecoveryContext {
  req: Request;
  res: Response;
}

/**
 * Result of a session recovery attempt
 */
export interface RecoveryResult {
  newTokenHash: string;
  version: number;
  duration: number;
}

/**
 * Session validation options
 */
export interface ValidationOptions {
  userId: string;
  userRole: string;
  tokenHash: string;
  path: string;
  recoveryContext?: RecoveryContext;
}

/**
 * Activity tracking data
 */
export interface ActivityData {
  userId: string;
  tokenHash: string;
  lastActivity: number;
  roleConfig: {
    inactivityTimeout: number;
    accessTokenTTL: number;
  };
}

/**
 * Session state from database
 */
export interface SessionState {
  id: string;
  lastActivity: Date | null;
  expiresAt: Date | null;
  tokenHash: string;
  isActive: boolean;
}

/**
 * Cache key constants
 */
export const CACHE_KEYS = {
  RECOVERY_LOCK: (userId: string) => `recovery_lock:${userId}`,
  USER_SESSION: (userId: string) => `user_session:${userId}`,
  TOKEN_ACTIVE: (tokenHash: string) => `token_active:${tokenHash}`,
  LAST_ACTIVITY: (tokenHash: string) => `last_activity:${tokenHash}`,
  USER_REFRESH: (userId: string, refreshHash: string) =>
    `user_refresh:${userId}:${refreshHash}`,
} as const;

/**
 * Session validation result
 */
export interface ValidationResult {
  isValid: boolean;
  reason?: string;
}

/**
 * Session extension result
 */
export interface ExtensionResult {
  success: boolean;
  extended: boolean;
  inactiveMs: number;
}
