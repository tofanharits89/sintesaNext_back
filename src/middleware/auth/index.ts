/**
 * Session Management Module - Index
 * Clean re-exports for easy importing and backward compatibility
 */

export { SessionManager } from "./SessionManager.js";

// Re-export all services and utilities for advanced usage
export { acquireRecoveryLock, releaseRecoveryLock, delay } from "./RecoveryLockManager.js";
export {
  attemptSessionRecovery,
  retrySessionRecovery,
} from "./SessionRecoveryService.js";
export {
  validateSessionMappings,
  enforceAbsoluteTimeout,
} from "./SessionValidationService.js";
export { extendActiveSession } from "./ActivityTracker.js";

// Export types
export type {
  RecoveryConfig,
  RecoveryContext,
  RecoveryResult,
  ValidationOptions,
  ActivityData,
  SessionState,
  ValidationResult,
  ExtensionResult,
} from "./types.js";

export { CACHE_KEYS } from "./types.js";
