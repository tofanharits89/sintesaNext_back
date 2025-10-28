/**
 * Session Management Module
 * Main middleware for session validation, cache management, and activity tracking
 *
 * Refactored for better modularity and scalability:
 * - RecoveryLockManager: Handles recovery locks
 * - SessionRecoveryService: Handles session recovery logic
 * - SessionValidationService: Handles session validation
 * - ActivityTracker: Handles activity tracking
 *
 * PHASE 1: Silent Session Recovery
 * When a session is not found in DB, attempts to recover using refresh token
 * before forcing logout. Maintains single-session architecture with graceful recovery.
 *
 * PHASE 3: Edge Case Handling
 * - Race condition prevention with recovery locks
 * - Graceful error handling with specific error types
 * - Retry logic for concurrent recovery attempts
 * - Proper cleanup on failures
 */

import { Request, Response, NextFunction } from "express";
import { AuthenticationError } from "../../utils/standardErrors.js";
import logger from "../../config/logger.js";
import {
  validateSessionMappings,
  enforceAbsoluteTimeout,
} from "./SessionValidationService.js";
import { extendActiveSession } from "./ActivityTracker.js";

/**
 * Main session validation middleware
 * Orchestrates the entire session validation flow by delegating to specialized services
 */
export const SessionManager = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const user = (req as any).user;
    const tokenHash = (req as any).tokenHash;

    logger.info(`[SessionManager] Starting for user: ${user?.id}, path: ${req.path}, tokenHash: ${tokenHash?.slice(0, 12)}...`);

    if (!user || !tokenHash) {
      logger.error(`[SessionManager] ❌ Missing user or tokenHash - User: ${!!user}, TokenHash: ${!!tokenHash}`);
      throw new AuthenticationError("Session validation failed");
    }

    // Step 1: Validate session mappings (with recovery context for Phase 1)
    logger.info(`[SessionManager] Step 1: Validating session mappings...`);
    await validateSessionMappings(user.id, user.role, tokenHash, req.path, { req, res });
    logger.info(`[SessionManager] ✅ Session mappings valid`);

    // Step 2: Enforce absolute timeout
    logger.info(`[SessionManager] Step 2: Enforcing absolute timeout...`);
    await enforceAbsoluteTimeout(user.id, tokenHash);
    logger.info(`[SessionManager] ✅ Absolute timeout check passed`);

    // Step 3: Extend active session with sliding window
    logger.info(`[SessionManager] Step 3: Extending active session...`);
    await extendActiveSession(user, tokenHash);
    logger.info(`[SessionManager] ✅ Session extended successfully`);

    logger.info(`[SessionManager] ✅ All checks passed for user: ${user.id}`);
    next();
  } catch (error: any) {
    logger.error(`[SessionManager] ❌ Session validation failed for user: ${(req as any).user?.id}, error: ${error.message}`, error.stack);
    if (error instanceof AuthenticationError) {
      throw error;
    }
    logger.error("Session manager error:", error);
    throw new AuthenticationError("Session validation failed");
  }
};
