// Ambient module declarations to ease TypeScript migration without behavior changes

// Token utilities
declare module "../utils/tokenHash.js" {
  export function hashToken(token: string): string;
  export function sha256Hex(input: string): string; // Backward compatibility alias
}

// Logger
declare module "../config/logger.js" {
  const logger: any;
  export default logger;
}

// Sequelize connections
declare module "../config/sequelize.js" {
  const sequelize: any;
  export default sequelize;
}
declare module "../config/sequelizeMonev.js" {
  const sequelizeMonev: any;
  export default sequelizeMonev;
}
declare module "../config/sequelizeTKD25.js" {
  const sequelizeTKD25: any;
  export default sequelizeTKD25;
}

// Socket handlers
declare module "../socket/socket.handlers.js" {
  export function getSocketInstance(): any;
}

// Models index
declare module "../models/index.js" {
  export const User: any;
  export const Session: any;
  export const Notification: any;
  export const NotificationRead: any;
  export const MenuUsage: any;
  export const SavedQuery: any;
}

// Services
declare module "../services/loginHistoryService.js" {
  export const LoginHistoryService: any;
}
declare module "../services/savedQueryService.js" {
  export const SavedQueryService: any;
}


// Response/Controller helpers
declare module "../utils/controllerHelpers.js" {
  export function handleControllerError(res: any, error: any, where?: string, fallbackMsg?: string): any;
  export function createControllerError(error: any, fallbackMsg?: string): any;
}
declare module "../utils/responseUtils.js" {
  export function createErrorResponse(
    message: string,
    code?: string | number,
    meta?: any,
    requestId?: string,
  ): any;
}
declare module "../utils/errorHandling.js" {
  export function createUserFriendlyError(
    type: string,
    message: string,
    details?: any,
  ): { message: string; type?: string; details?: any };
}
declare module "../utils/responseHelpers.js" {
  export function sendSuccess(res: any, data?: any, message?: string, code?: number, meta?: any): any;
  export function sendCreated(res: any, data?: any, message?: string): any;
  export function sendNoContent(res: any): any;
  export function sendError(res: any, message?: string, code?: number, type?: string): any;
  export function sendNotFound(res: any, message?: string): any;
}

// Field mapper
declare module "../utils/fieldMapper.js" {
  export function mapUserFieldsToFrontend(user: any): any;
  export function mapUserFieldsToDatabase(user: any): any;
  export function mapUserArrayToFrontend(users: any[]): any[];
}

// Socket handlers (used by TS shim src/socket/socket.handlers.ts)
declare module "./socket.handlers.js" {
  export function initializeSocket(server: any, corsOptions?: any): any;
  export function getSocketInstance(): any;
  const _default: any;
  export default _default;
}

// SocketCore JS module used by services via dynamic import
declare module "../socket/core/SocketCore.js" {
  export const socketCore: any;
  const _default: any;
  export default _default;
}

// Socket modules as imported by src/socket/socketHandlers.ts
declare module "./core/SocketCore.js" {
  export const socketCore: any;
}
declare module "./handlers/NotificationHandler.js" {
  export const notificationHandler: any;
}
declare module "./handlers/AuthHandler.js" {
  export const authHandler: any;
}
declare module "./handlers/MessagingHandler.js" {
  export function setupMessagingHandlers(io: any, socket: any, connectionManager: any): void;
}
