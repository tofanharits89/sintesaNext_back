/**
 * Session Management Service
 *
 * Refactored modular session service that maintains backward compatibility
 * while providing improved maintainability and scalability.
 *
 * This is the authoritative session service implementation.
 * All session operations should go through this service.
 */

// Re-export the simplified session service
export { SimplifiedSessionService as SessionService, initSimplifiedSessionCleanup as initSessionCleanup } from './session/simplified-index.js';
export { default } from './session/simplified-index.js';