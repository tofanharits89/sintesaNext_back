import logger from '../../../config/logger.js';
import sequelize from '../../../config/sequelize.js';
import { Notification, NotificationRead, User } from '../../../models/index.js';
import { Op } from "sequelize";

/**
 * NotificationHandler - Specialized handler for notification broadcasting (TypeScript port)
 * Behavior preserved from src/socket/handlers/NotificationHandler.js
 */
export class NotificationHandler {
  public io: any;
  public connectionManager: any;

  constructor() {
    this.io = null;
    this.connectionManager = null;
  }

  /**
   * Initialize the notification handler with Socket.IO instance and connection manager
   */
  initialize(io: any, connectionManager: any) {
    this.io = io;
    this.connectionManager = connectionManager;
    logger.info("NotificationHandler initialized");
  }

  /**
   * Standardized error response format
   */
  createErrorResponse(code: string, message: string, details: any = null) {
    return {
      success: false,
      error: {
        code,
        message,
        details,
        timestamp: new Date().toISOString(),
      },
    };
  }

  /**
   * Standardized success response format
   */
  createSuccessResponse(data: any = null, message: string | null = null) {
    return {
      success: true,
      data,
      message,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Input validation utility
   */
  validateInput(data: any, requiredFields: string[] = []) {
    if (!data || typeof data !== "object") {
      return { isValid: false, error: "Invalid data format" };
    }

    for (const field of requiredFields) {
      if ((data as any)[field] === undefined || (data as any)[field] === null) {
        return { isValid: false, error: `Missing required field: ${field}` };
      }
    }

    return { isValid: true };
  }

  /**
   * Validate room permissions
   */
  validateRoomPermission(user: any, roomName: string) {
    try {
      // Personal user rooms
      if (roomName.startsWith("user:")) {
        const roomUserId = roomName.split(":")[1];
        return roomUserId === String(user.id);
      }

      // Role-based rooms
      if (roomName.startsWith("role:")) {
        const roomRole = roomName.split(":")[1];
        return roomRole === user.role;
      }

      // Kanwil rooms
      if (roomName.startsWith("kanwil:")) {
        const roomKanwil = roomName.split(":")[1];
        return user.kdkanwil === roomKanwil;
      }

      // KPPN rooms
      if (roomName.startsWith("kppn:")) {
        const roomKppn = roomName.split(":")[1];
        return user.kdkppn === roomKppn;
      }

      // Channel rooms (dashboard access)
      if (roomName.startsWith("channel:")) {
        return user.role !== "lainnya";
      }

      return false;
    } catch (error: any) {
      logger.error(`Error validating room permission for ${roomName}:`, error);
      return false;
    }
  }

  /**
   * Check if user has permission to create notifications
   */
  hasNotificationPermission(user: any) {
    return ["super_admin", "co_admin"].includes(user.role);
    }

  /**
   * Register notification event handlers for a socket
   */
  registerHandlers(socket: any) {
    const { user } = socket;

    // Enhanced notification creation handler with proper validation
    socket.on("notification:create", async (data: any) => {
      try {
        if (!this.connectionManager.checkRateLimit(socket.id, "notification:create")) {
          socket.emit(
            "error",
            this.createErrorResponse("RATE_LIMIT_EXCEEDED", "Rate limit exceeded"),
          );
          return;
        }

        // Check permissions
        if (!this.hasNotificationPermission(user)) {
          socket.emit(
            "notification:error",
            this.createErrorResponse(
              "PERMISSION_DENIED",
              "You do not have permission to create notifications",
            ),
          );
          return;
        }

        // Validate input
        const validation = this.validateInput(data, ["title", "message"]);
        if (!validation.isValid) {
          socket.emit(
            "notification:error",
            this.createErrorResponse("INVALID_INPUT", validation.error || "Invalid input"),
          );
          return;
        }

        const { title, message, type, priority, recipients, expiresAt } = data || {};

        // Normalize recipients: allow 'all' or array of usernames or userIds
        let normalizedRecipients: any = "all";
        if (Array.isArray(recipients) && recipients.length > 0) {
          const looksLikeUUID = (s: any) => typeof s === "string" && /^[0-9a-fA-F-]{36}$/.test(s);
          if ((recipients as any[]).every((r) => looksLikeUUID(r))) {
            normalizedRecipients = recipients;
          } else {
            const users = await (User as any).findAll({
              where: { username: { [Op.in]: recipients } },
              attributes: ["id", "username"],
            });
            normalizedRecipients = (users as any[]).map((u: any) => u.id);
          }
        }

        // Persist notification
        const created = await (Notification as any).create({
          title,
          message,
          type: type || "info",
          priority: priority || "medium",
          sender_id: user.id,
          recipients: normalizedRecipients === "all" ? "all" : normalizedRecipients,
          expires_at: expiresAt ? new Date(expiresAt) : null,
        });

        const payload = {
          id: (created as any).id,
          title: (created as any).title,
          message: (created as any).message,
          type: (created as any).type,
          priority: (created as any).priority,
          sender: user.name,
          recipients: recipients || "all",
          createdAt: (created as any).created_at,
          expiresAt: (created as any).expires_at,
        };

        // Broadcast notification using ConnectionManager
        this.broadcastNotification(payload as any, recipients || "all");

        socket.emit(
          "notification:created",
          this.createSuccessResponse(payload, "Notification created successfully"),
        );
        logger.info(`Notification created by ${user.username}`);
      } catch (error: any) {
        logger.error(`Notification create error: ${error.message}`);
        socket.emit(
          "notification:error",
          this.createErrorResponse("NOTIFICATION_ERROR", "Failed to create notification"),
        );
      }
    });

    // Enhanced data subscription handler
    socket.on("data:subscribe", (data: any) => {
      try {
        if (!this.connectionManager.checkRateLimit(socket.id, "data:subscribe")) {
          socket.emit(
            "error",
            this.createErrorResponse("RATE_LIMIT_EXCEEDED", "Rate limit exceeded"),
          );
          return;
        }

        const validation = this.validateInput(data, ["channel"]);
        if (!validation.isValid) {
          socket.emit("error", this.createErrorResponse("INVALID_INPUT", validation.error || "Invalid input"));
          return;
        }

        const { channel } = data || {};
        const channelRoom = `channel:${channel}`;

        // Validate room permission
        if (!this.validateRoomPermission(user, channelRoom)) {
          socket.emit(
            "error",
            this.createErrorResponse(
              "PERMISSION_DENIED",
              "You do not have permission to access this channel",
            ),
          );
          return;
        }

        socket.join(channelRoom);

        // Socket.IO automatically tracks room membership

        socket.emit(
          "data:subscribed",
          this.createSuccessResponse({ channel }, `Subscribed to ${channel} channel`),
        );
        logger.info(`User ${user.username} subscribed to ${channel} channel`);
      } catch (error: any) {
        logger.error(`Data subscription error for ${user.username}: ${error.message}`);
        socket.emit(
          "error",
          this.createErrorResponse("SUBSCRIPTION_ERROR", "Failed to subscribe to channel"),
        );
      }
    });

    // Note: Login notifications are handled in authController.js during actual login attempts
    // We don't broadcast login notifications here to avoid false notifications on socket reconnections/page refreshes

    logger.debug(`Notification handlers registered for user ${user.username} (${socket.id})`);
  }

  /**
   * Broadcast notification with enhanced targeting using ConnectionManager
   */
  broadcastNotification(notification: any, recipients: any) {
    try {
      if (!this.io) {
        logger.error("Socket.IO instance not initialized");
        return;
      }

      if (recipients === "all") {
        // Phase-in approach: emit both old and new formats for backward compatibility
        this.io.emit("notification:new", notification); // Legacy format (raw object)
        this.io.emit("notification:new:v2", this.createSuccessResponse(notification)); // New format (wrapped)
        logger.debug("Broadcasted notification to all users");
      } else if (Array.isArray(recipients)) {
        let sentCount = 0;
        (recipients as any[]).forEach((username) => {
          // O(1) username to userId lookup using ConnectionManager
          const userId = this.connectionManager.getUserIdByUsername(username);
          if (userId && this.connectionManager.isUserConnected(userId)) {
            // Send to user's personal room for efficiency
            // Phase-in approach: emit both old and new formats for backward compatibility
            this.io.to(`user:${userId}`).emit("notification:new", notification); // Legacy format (raw object)
            this.io
              .to(`user:${userId}`)
              .emit("notification:new:v2", this.createSuccessResponse(notification)); // New format (wrapped)
            sentCount++;
          }
        });
        logger.debug(`Broadcasted notification to ${sentCount} specific users`);
      }
    } catch (error: any) {
      logger.error(`Error broadcasting notification: ${error.message}`);
    }
  }

  /**
   * Enhanced broadcast data update with proper targeting
   */
  broadcastDataUpdate(type: string, data: any, filter: any) {
    try {
      if (!this.io) {
        logger.error("Socket.IO instance not initialized");
        return;
      }

      let targetRoom = "channel:dashboard";

      if (filter) {
        if ((filter as any).kanwil) {
          targetRoom = `kanwil:${(filter as any).kanwil}`;
        } else if ((filter as any).kppn) {
          targetRoom = `kppn:${(filter as any).kppn}`;
        } else if ((filter as any).role) {
          targetRoom = `role:${(filter as any).role}`;
        }
      }

      const updateData = this.createSuccessResponse(
        {
          type,
          data,
          filter,
        },
        "Data update",
      );

      this.io.to(targetRoom).emit("data:update", updateData);
      logger.debug(`Broadcasted data update of type ${type} to room ${targetRoom}`);
    } catch (error: any) {
      logger.error(`Error broadcasting data update: ${error.message}`);
    }
  }

  /**
   * Enhanced notification sending with proper targeting using ConnectionManager
   */
  sendNotificationToUsers(notification: any, userIds: string[]) {
    try {
      if (!this.io) {
        logger.error("Socket.IO instance not initialized");
        return;
      }

      if (!Array.isArray(userIds)) {
        logger.error("sendNotificationToUsers: userIds must be an array");
        return;
      }

      const notificationData = this.createSuccessResponse(notification);
      let sentCount = 0;

      userIds.forEach((userId) => {
        if (this.connectionManager.isUserConnected(userId)) {
          // Phase-in approach: emit both old and new formats for backward compatibility
          this.io.to(`user:${userId}`).emit("notification:new", notification); // Legacy format (raw object)
          this.io.to(`user:${userId}`).emit("notification:new:v2", notificationData); // New format (wrapped)
          sentCount++;
        }
      });

      logger.debug(`Sent notification to ${sentCount} users`);
    } catch (error: any) {
      logger.error(`Error sending notification to users: ${error.message}`);
    }
  }

  /**
   * Broadcast user login notification
   * @deprecated This method is no longer used. Login notifications are handled in authController.js
   * to ensure they only trigger on actual login attempts, not socket reconnections.
   */
  broadcastUserLogin(user: any) {
    try {
      if (!this.io) {
        logger.error("Socket.IO instance not initialized");
        return;
      }

      const loginNotification = {
        id: Date.now().toString(),
        type: "user_login",
        title: "User Login",
        message: `${user.name} has joined`,
        user: {
          id: user.id,
          username: user.username,
          name: user.name,
          role: user.role,
        },
        createdAt: new Date().toISOString(),
        loginTime: new Date().toISOString(),
        timestamp: Date.now().toString(),
      };

      // Broadcast to all connected users
      this.io.emit("user:login", loginNotification);
      this.io.emit("user:login:v2", this.createSuccessResponse(loginNotification));

      logger.debug(`Broadcasted login notification for user ${user.username}`);
    } catch (error: any) {
      logger.error(`Error broadcasting user login: ${error.message}`);
    }
  }

  /**
   * Broadcast updated online users list
   */
  broadcastOnlineUsers() {
    try {
      if (!this.io) {
        logger.error("Socket.IO instance not initialized");
        return;
      }

      const onlineUsers = this.connectionManager.getOnlineUsersList();

      // Phase-in approach: emit both old and new formats
      this.io.emit("users:online", onlineUsers); // Old format for backward compatibility
      this.io.emit("users:online:v2", this.createSuccessResponse(onlineUsers)); // New format with success response

      logger.debug(`Broadcasted online users list (${onlineUsers.length} users)`);
    } catch (error: any) {
      logger.error(`Error broadcasting online users: ${error.message}`);
    }
  }

  /**
   * Handle user disconnect notification
   */
  handleUserDisconnect(user: any) {
    try {
      // Broadcast updated online users list after disconnect
      this.broadcastOnlineUsers();

      logger.debug(`Handled disconnect notification for user ${user.username}`);
    } catch (error: any) {
      logger.error(`Error handling user disconnect notification: ${error.message}`);
    }
  }

  /**
   * Get notification statistics
   */
  getNotificationStats() {
    try {
      const connectionStats = this.connectionManager.getConnectionStats();

      return {
        ...connectionStats,
        notificationHandler: "active",
        timestamp: new Date().toISOString(),
      };
    } catch (error: any) {
      logger.error(`Error getting notification stats: ${error.message}`);
      return null;
    }
  }
}

// Export singleton instance
export const notificationHandler = new NotificationHandler();

// Export class for testing or custom instances
export default NotificationHandler;
// No-op TS shim intentionally left empty. Use JS implementation directly.
