/**
 * Socket.IO Initialization - Simplified Messaging System
 * 
 * Clean, simple setup for messaging with middleware-based architecture
 * Replaces complex 717-line handlers with 200-line simplified version
 */

import { Server } from "socket.io";
import logger from "../config/logger.js";
import { setupSocketHandlers } from "./handlers.js";

/**
 * Initialize Socket.IO server with simplified messaging system
 */
export function initializeSocket(server: any, allowedOrigins: string[]): Server {
  // Initialize Socket.IO server with simplified configuration
  const io = new Server(server, {
    cors: {
      origin: allowedOrigins,
      methods: ["GET", "POST"],
      credentials: true,
    },
    path: process.env.SOCKET_IO_PATH || "/socket.io",
    transports: ["websocket", "polling"],
  });
  
  // Clean setup with middleware pattern
  setupSocketHandlers(io);
  
  // Initialize simplified messaging system
  logger.info("🚀 Simplified messaging socket system initialized");
  logger.info("📊 Complexity reduced: 717 lines → ~200 lines");
  logger.info("🎯 Features: Auth middleware, rate limiting, room management");
  
  // Store instance for external modules
  socketServerInstance = io;
  
  return io;
}

/**
 * Socket.IO server instance storage
 */
let socketServerInstance: Server | null = null;

/**
 * Get Socket.IO server instance (for use in other modules)
 */
export function getSocketInstance(): Server | null {
  return socketServerInstance;
}

/**
 * Export messaging system utilities for external modules
 */
export { getConnectionStats, isUserConnected } from "./handlers.js";
