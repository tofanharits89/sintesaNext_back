/**
 * TypeScript implementation of socket handlers.
 * Provides a full TypeScript implementation of socket handlers, preserving NodeNext .js specifiers and behavior.
 */
import logger from "../config/logger.js";
import * as SocketCoreMod from "./core/SocketCore.js";
import * as NotificationHandlerMod from "./handlers/NotificationHandler.js";
import * as MessagingHandlerMod from "./handlers/MessagingHandler.js";

/**
 * initializeSocket - Thin orchestration layer that initializes the unified SocketCore
 * and registers specialized handlers.
 *
 * This function intentionally keeps responsibilities minimal: create/initialize
 * the Socket.IO server via SocketCore, register specialized handlers (messaging,
 * notifications, etc.), and return the initialized Socket.IO instance.
 *
 * All lower-level concerns (authentication middleware, connection tracking,
 * cleanup, rate limiting) are handled by SocketCore and ConnectionManager.
 *
 * @param {http.Server} server - Node HTTP server to attach Socket.IO to
 * @param {Object} corsOptions - CORS configuration for Socket.IO
 * @returns {Server} Initialized Socket.IO server instance
 */
export const initializeSocket = (server: any, corsOptions: any = {}) => {
  try {
    logger.info("Initializing socket subsystem via SocketCore");

    // Initialize Socket.IO core (authentication middleware, connection manager, cleanup, etc.)
    (SocketCoreMod as any).socketCore.initialize(server, corsOptions);
    const io: any = (SocketCoreMod as any).socketCore.getServer();
    // Ensure proper shutdown clears background intervals (useful for tests calling io.close())
    try {
      const originalClose = io.close.bind(io);
      let shuttingDown = false;
      
      io.close = (...args: any[]) => {
        if (!shuttingDown) {
          shuttingDown = true;
          try {
            // Clear cleanup intervals and shutdown handlers without calling io.close() again
            const socketCore = (SocketCoreMod as any).socketCore;
            
            // Set shutdown flag to prevent circular calls
            if (socketCore && typeof socketCore.isShuttingDown !== 'undefined') {
              socketCore.isShuttingDown = true;
            }
            
            // Clear cleanup interval directly
            if (socketCore && socketCore.cleanupInterval) {
              clearInterval(socketCore.cleanupInterval);
              socketCore.cleanupInterval = null;
            }
            
            // Shutdown connection manager
            if (socketCore && socketCore.connectionManager && typeof socketCore.connectionManager.shutdown === 'function') {
              socketCore.connectionManager.shutdown();
            }
            
            // Shutdown handlers without calling io.close()
            if (socketCore && socketCore.handlers) {
              for (const [name, handler] of socketCore.handlers) {
                try {
                  if (typeof handler.shutdown === 'function') {
                    handler.shutdown();
                  }
                } catch (handlerError: any) {
                  logger.warn(`Error shutting down handler ${name}: ${handlerError?.message || handlerError}`);
                }
              }
            }
            
            logger.debug("Socket cleanup completed before io.close()");
          } catch (e: any) {
            logger.warn(
              "Error during socket cleanup on io.close():",
              e?.message || e,
            );
          }
        }
        
        // Always call the original close method
        return originalClose(...args);
      };
      
      logger.debug("Successfully patched io.close() for shutdown cleanup");
    } catch (patchErr: any) {
      logger.warn(
        "Failed to patch io.close() for shutdown cleanup:",
        patchErr?.message || patchErr,
      );
    }

    // Initialize or configure specialized handlers that require the io instance.
    try {
      if (
        typeof (NotificationHandlerMod as any).notificationHandler.initialize === "function" &&
        !(NotificationHandlerMod as any).notificationHandler.io
      ) {
        (NotificationHandlerMod as any).notificationHandler.initialize(
          io,
          (SocketCoreMod as any).socketCore.getConnectionManager(),
        );
        logger.debug("NotificationHandler initialized and attached to SocketCore");
      } else if ((NotificationHandlerMod as any).notificationHandler.io) {
        logger.debug("NotificationHandler already initialized, skipping");
      }
    } catch (err: any) {
      logger.error("Failed to initialize NotificationHandler:", err);
    }

    // Register notification handler adapter for per-socket setup
    try {
      // Adapter provides the required setup(io, socket, user, connectionManager) method
      (SocketCoreMod as any).socketCore.registerHandler("notification", {
        setup: (ioInstance: any, socket: any, user: any, connectionManager: any) => {
          // notificationHandler expects to register socket-level handlers.
          // Use registerHandlers if available, otherwise attempt to call generic setup methods.
          if (
            typeof (NotificationHandlerMod as any).notificationHandler.registerHandlers === "function"
          ) {
            (NotificationHandlerMod as any).notificationHandler.registerHandlers(socket, {
              io: ioInstance,
              connectionManager,
            });
          } else if (
            typeof (NotificationHandlerMod as any).notificationHandler.setup === "function"
          ) {
            // fallback: call setup with similar signature
            (NotificationHandlerMod as any).notificationHandler.setup(
              ioInstance,
              socket,
              user,
              connectionManager,
            );
          } else {
            // no-op if handler does not provide a socket-level registration function
            logger.debug(
              "NotificationHandler has no registerHandlers or setup method; skipping per-socket registration",
            );
          }
        },
      });
      logger.debug("Registered notification handler with SocketCore");
    } catch (err: any) {
      logger.error("Failed to register notification handler with SocketCore:", err);
    }

    // Register messaging handler
    try {
      (SocketCoreMod as any).socketCore.registerHandler("messaging", {
        setup: (ioInstance: any, socket: any, user: any, connectionManager: any) => {
          (MessagingHandlerMod as any).setupMessagingHandlers(
            ioInstance,
            socket,
            connectionManager,
          );
        },
      });
      logger.debug("Registered messaging handler with SocketCore");
    } catch (err: any) {
      logger.error("Failed to register messaging handler with SocketCore:", err);
    }

    // Auth handler registration disabled - handshake handling consolidated in SocketCore
    // Optionally register auth-related utilities if needed (SocketCore already sets auth middleware).
    // We register an adapter to expose any per-socket auth-related hooks (like handshake handling).
    try {
      (SocketCoreMod as any).socketCore.registerHandler("auth", {
        setup: (ioInstance: any, socket: any, user: any, connectionManager: any) => {
          // Handshake handling is now consolidated in SocketCore._setupHandshakeHandling
          // AuthHandler.setupHandshakeHandler is disabled to avoid duplicate handshake logic
          logger.debug("Auth handler setup - handshake handling managed by SocketCore");

          // Note: If other auth-related per-socket setup is needed in the future,
          // it can be added here without the handshake handling
        },
      });
      logger.debug("Registered auth adapter with SocketCore (handshake handling disabled)");
    } catch (err: any) {
      logger.error("Failed to register auth adapter with SocketCore:", err);
    }

    logger.info("Socket subsystem initialized successfully via SocketCore");
    return io;
  } catch (error: any) {
    logger.error("Failed to initialize socket subsystem:", error);
    throw error;
  }
};

/**
 * Get the Socket.IO instance from SocketCore
 * @returns {Server|null} Socket.IO server instance or null if not initialized
 */
export const getSocketInstance = () => {
  return (SocketCoreMod as any).socketCore.getServer();
};

export default initializeSocket;
