// Auth Module - Central exports
// This maintains backward compatibility while organizing code

// Controllers
export * from './controllers/login.controller.js';
export * from './controllers/session.controller.js';
export * from './controllers/user.controller.js';
export * from './controllers/csrf.controller.js';
// Debug controller removed in simplified model

// Services
export * from './services/login-history.service.js';

// Routes
export { default as authRoutes } from './routes/auth.routes.js';

// Types
export * from './types/index.js';

// Middleware
export * from './middleware/index.js';
