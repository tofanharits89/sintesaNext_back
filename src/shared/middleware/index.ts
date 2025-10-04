// Shared middleware
// Re-export existing middleware that's used across modules

// Re-export existing middleware
export * from '../../middleware/auth.js';
export * from '../../middleware/authorize.js';
export { default as cacheMiddleware } from '../../middleware/cacheMiddleware.js';
export { default as errorHandler } from '../../middleware/errorHandler.js';
export * from '../../middleware/rateLimitMiddleware.js';
export { default as securityHeaders } from '../../middleware/securityHeaders.js';
export { default as sessionMiddleware } from '../../middleware/sessionMiddleware.js';
export { default as validationErrorHandler } from '../../middleware/validationErrorHandler.js';
export { default as inputSanitizationMiddleware } from '../../middleware/inputSanitizationMiddleware.js';
export { default as ipBlocker } from '../../middleware/ipBlocker.js';
