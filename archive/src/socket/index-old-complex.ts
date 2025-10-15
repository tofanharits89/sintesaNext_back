/**
 * Simplified Socket.IO Initialization
 *
 * Clean, simple initialization following Socket.IO best practices
 * Single entry point for socket configuration
 */

import { Server } from "socket.io";
import { setupSocketAuthentication } from "../middleware/socketAuth.js";
import { setupSocketHandlers } from "./handlers.js";

/**
 * Socket configuration options
 */
const socketConfig = {
  cors: {
    origin: process.env.FRONTEND_URL || ["http://localhost:3000", "http://localhost:3001"],
    methods: ["GET", "POST"],
    credentials: true,
  },
  pingTimeout: 60000,
  pingInterval: 25000,
  transports: ["websocket", "polling"] as any,
  allowEIO3: true,
};

/**
 * Initialize Socket.IO server with simplified architecture
 * @param server - HTTP server instance
 * @param corsOptions - Optional CORS configuration (overrides defaults)
 * @returns Initialized Socket.IO server instance
 */
export function initializeSocket(server: any, corsOptions: any = {}) {
  try {
    logger.info("Initializing simplified Socket.IO server...");

    // Merge CORS options
    const finalConfig = {
      ...socketConfig,
      cors: {
        ...socketConfig.cors,
        ...corsOptions,
      },
    };

    // Create Socket.IO server
    const io = new Server(server, finalConfig);

    // Setup authentication
    setupSocketAuthentication(io);

    // Setup event handlers
    setupSocketHandlers(io);

    logger.info("Socket.IO server initialized successfully");
    return io;
  } catch (error) {
    logger.error(`Failed to initialize Socket.IO server: ${(error as Error).message}`);
    throw error;
  }
}

/**
 * Get Socket.IO server instance (for use in other modules)
 * Note: This should be called after initializeSocket
 */
export function getSocketInstance(): Server | null {
  // This would typically be stored in a module-level variable
  // For now, return null - in a real implementation, you'd store the io instance
  return null;
}

// Export utility functions
export * from "./handlers.js";

// Add logger import
import logger from "../config/logger.js";