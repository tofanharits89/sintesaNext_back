import logger from "../config/logger.js";
import { socketCore } from "./core/SocketCore.js";
import { notificationHandler } from "./handlers/NotificationHandler.js";
import { authHandler } from "./handlers/AuthHandler.js";
import { setupMessagingHandlers } from "./handlers/MessagingHandler.js";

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
export const initializeSocket = (server, corsOptions = {}) => {
  try {
    logger.info("Initializing socket subsystem via SocketCore");

    // Initialize Socket.IO core (authentication middleware, connection manager, cleanup, etc.)
    const io = socketCore.initialize(server, corsOptions);
    // Ensure proper shutdown clears background intervals (useful for tests calling io.close())
    try {
      const originalClose = io.close.bind(io);
      let shuttingDown = false;
      io.close = (...args) => {
        if (!shuttingDown) {
          shuttingDown = true;
          try {
            // socketCore.shutdown() will call io.close() internally
            socketCore.shutdown();
          } catch (e) {
            logger?.warn?.("Error during socketCore shutdown on io.close():", e?.message || e);
          }
          // Do not call originalClose here; shutdown will invoke it once
          return;
        }
        return originalClose(...args);
      };
    } catch (patchErr) {
      logger?.warn?.(
        "Failed to patch io.close() for shutdown cleanup:",
        patchErr?.message || patchErr,
      );
    }

    // Initialize or configure specialized handlers that require the io instance.
    try {
      if (typeof notificationHandler.initialize === "function" && !notificationHandler.io) {
        notificationHandler.initialize(io, socketCore.getConnectionManager());
        logger.debug("NotificationHandler initialized and attached to SocketCore");
      } else if (notificationHandler.io) {
        logger.debug("NotificationHandler already initialized, skipping");
      }
    } catch (err) {
      logger.error("Failed to initialize NotificationHandler:", err);
    }

    // Register notification handler adapter for per-socket setup
    try {
      // Adapter provides the required setup(io, socket, user, connectionManager) method
      socketCore.registerHandler("notification", {
        setup: (ioInstance, socket, user, connectionManager) => {
          // notificationHandler expects to register socket-level handlers.
          // Use registerHandlers if available, otherwise attempt to call generic setup methods.
          if (typeof notificationHandler.registerHandlers === "function") {
            notificationHandler.registerHandlers(socket, {
              io: ioInstance,
              connectionManager,
            });
          } else if (typeof notificationHandler.setup === "function") {
            // fallback: call setup with similar signature
            notificationHandler.setup(ioInstance, socket, user, connectionManager);
          } else {
            // no-op if handler does not provide a socket-level registration function
            logger.debug(
              "NotificationHandler has no registerHandlers or setup method; skipping per-socket registration",
            );
          }
        },
      });
      logger.debug("Registered notification handler with SocketCore");
    } catch (err) {
      logger.error("Failed to register notification handler with SocketCore:", err);
    }

    // Register messaging handler
    try {
      socketCore.registerHandler("messaging", {
        setup: (ioInstance, socket, user, connectionManager) => {
          setupMessagingHandlers(ioInstance, socket, connectionManager);
        },
      });
      logger.debug("Registered messaging handler with SocketCore");
    } catch (err) {
      logger.error("Failed to register messaging handler with SocketCore:", err);
    }

    // Auth handler registration disabled - handshake handling consolidated in SocketCore
    // Optionally register auth-related utilities if needed (SocketCore already sets auth middleware).
    // We register an adapter to expose any per-socket auth-related hooks (like handshake handling).
    try {
      socketCore.registerHandler("auth", {
        setup: (ioInstance, socket, user, connectionManager) => {
          // Handshake handling is now consolidated in SocketCore._setupHandshakeHandling
          // AuthHandler.setupHandshakeHandler is disabled to avoid duplicate handshake logic
          logger.debug("Auth handler setup - handshake handling managed by SocketCore");

          // Note: If other auth-related per-socket setup is needed in the future,
          // it can be added here without the handshake handling
        },
      });
      logger.debug("Registered auth adapter with SocketCore (handshake handling disabled)");
    } catch (err) {
      logger.error("Failed to register auth adapter with SocketCore:", err);
    }

    logger.info("Socket subsystem initialized successfully via SocketCore");
    return io;
  } catch (error) {
    logger.error("Failed to initialize socket subsystem:", error);
    throw error;
  }
};

/**
 * Get the Socket.IO instance from SocketCore
 * @returns {Server|null} Socket.IO server instance or null if not initialized
 */
export const getSocketInstance = () => {
  return socketCore.getIO();
};

export default initializeSocket;
