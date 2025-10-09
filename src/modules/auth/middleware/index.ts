// Auth Module Middleware
// Central exports for all auth-related middleware

export * from "./saved-query-auth.middleware.js";
export * from "./internalAuth.middleware.js";

// Note: Main auth middleware is located at ../../middleware/auth.ts
// to avoid duplication and maintain single source of truth
