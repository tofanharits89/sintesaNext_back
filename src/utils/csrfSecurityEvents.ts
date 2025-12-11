/**
 * CSRF Security Event Handlers
 *
 * Provides functions to invalidate CSRF tokens on security-critical events.
 * Uses atomic cache operations to ensure consistent state.
 *
 * Security Events:
 * - Password change
 * - Logout
 * - Role change
 * - Account lock/unlock
 * - Session termination
 */

import logger from '../config/logger.js';
import { invalidateCSRFBySessionId } from './csrfSimple.js';
import { destroySessionBySid } from '../services/infrastructure/session/sessionStore.js';

/**
 * Invalidate all CSRF tokens for a session
 * Call this when a session is being terminated
 */
export async function handleSessionTermination(sessionSid: string): Promise<void> {
  try {
    // Invalidate CSRF tokens
    await invalidateCSRFBySessionId(sessionSid);

    // Delete the session
    await destroySessionBySid(sessionSid);

    logger.info('[CSRF-Security] Session terminated and CSRF tokens invalidated', {
      sessionSid: sessionSid.substring(0, 8) + '...',
    });
  } catch (error) {
    logger.error('[CSRF-Security] Error during session termination', {
      sessionSid: sessionSid.substring(0, 8) + '...',
      error: (error as Error).message,
    });
    throw error;
  }
}

/**
 * Invalidate CSRF tokens when user changes password
 * This prevents session fixation attacks
 */
export async function handlePasswordChange(sessionSid: string, userId: number): Promise<void> {
  try {
    await invalidateCSRFBySessionId(sessionSid);

    logger.info('[CSRF-Security] CSRF tokens invalidated after password change', {
      userId,
      sessionSid: sessionSid.substring(0, 8) + '...',
    });
  } catch (error) {
    logger.error('[CSRF-Security] Error invalidating CSRF after password change', {
      userId,
      sessionSid: sessionSid.substring(0, 8) + '...',
      error: (error as Error).message,
    });
    throw error;
  }
}

/**
 * Invalidate CSRF tokens when user role changes
 * This prevents privilege escalation attacks
 */
export async function handleRoleChange(sessionSid: string, userId: number, newRole: string): Promise<void> {
  try {
    await invalidateCSRFBySessionId(sessionSid);

    logger.info('[CSRF-Security] CSRF tokens invalidated after role change', {
      userId,
      newRole,
      sessionSid: sessionSid.substring(0, 8) + '...',
    });
  } catch (error) {
    logger.error('[CSRF-Security] Error invalidating CSRF after role change', {
      userId,
      newRole,
      sessionSid: sessionSid.substring(0, 8) + '...',
      error: (error as Error).message,
    });
    throw error;
  }
}

/**
 * Invalidate CSRF tokens when account is locked
 */
export async function handleAccountLock(sessionSid: string, userId: number): Promise<void> {
  try {
    await invalidateCSRFBySessionId(sessionSid);

    logger.info('[CSRF-Security] CSRF tokens invalidated after account lock', {
      userId,
      sessionSid: sessionSid.substring(0, 8) + '...',
    });
  } catch (error) {
    logger.error('[CSRF-Security] Error invalidating CSRF after account lock', {
      userId,
      sessionSid: sessionSid.substring(0, 8) + '...',
      error: (error as Error).message,
    });
    throw error;
  }
}

/**
 * Invalidate CSRF tokens when account is unlocked
 */
export async function handleAccountUnlock(sessionSid: string, userId: number): Promise<void> {
  try {
    await invalidateCSRFBySessionId(sessionSid);

    logger.info('[CSRF-Security] CSRF tokens invalidated after account unlock', {
      userId,
      sessionSid: sessionSid.substring(0, 8) + '...',
    });
  } catch (error) {
    logger.error('[CSRF-Security] Error invalidating CSRF after account unlock', {
      userId,
      sessionSid: sessionSid.substring(0, 8) + '...',
      error: (error as Error).message,
    });
    throw error;
  }
}

/**
 * Convenience function to invalidate all CSRF tokens for a user across all sessions
 * This is useful for emergency security responses
 */
export async function invalidateAllUserCSRF(userId: number): Promise<void> {
  // In a real implementation, you would:
  // 1. Query all sessions for the user
  // 2. Invalidate CSRF for each session
  // For now, we just log the event

  logger.warn('[CSRF-Security] Emergency CSRF invalidation requested for user', {
    userId,
    action: 'This would invalidate all sessions for the user in a full implementation',
  });
}
