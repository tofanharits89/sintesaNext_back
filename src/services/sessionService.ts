/**
 * Session Management Service
 *
 * Refactored modular session service that maintains backward compatibility
 * while providing improved maintainability and scalability.
 */

// Re-export the modular session service to maintain backward compatibility
export { SessionService, initSessionCleanup } from "./session/index.js";
export { default } from "./session/index.js";