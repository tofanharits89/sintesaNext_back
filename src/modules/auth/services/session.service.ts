/**
 * Session Management Service
 *
 * Refactored modular session service that maintains backward compatibility
 * while providing improved maintainability and scalability.
 *
 * This is the authoritative session service implementation.
 * All session operations should go through this service.
 */

// Re-export the modular session service to maintain backward compatibility
export { SessionService, initSessionCleanup } from './session/index.js';
export { default } from './session/index.js';