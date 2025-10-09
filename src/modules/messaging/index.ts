// Messaging Module - Central exports

// Controllers - Export with namespace to avoid conflicts
import * as MessagingController from './controllers/messaging.controller.js';
import * as NotificationController from './controllers/notification.controller.js';

export { MessagingController, NotificationController };

// Services
export { default as ConversationService } from './services/conversation.service.js';
export { default as MessageService } from './services/message.service.js';
export { default as NotificationService } from './services/notification.service.js';

// Routes
export { default as messagingRoutes } from './routes/messaging.routes.js';
export { default as notificationRoutes } from './routes/notification.routes.js';

// Types
export * from './types/index.js';

// Socket handlers are now centralized in src/socket/handlers.ts
