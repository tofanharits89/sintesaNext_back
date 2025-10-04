import type { Request, Response } from "express";
import { Op } from "sequelize";
import sequelize from '../../../config/sequelize.js';
import { Notification, NotificationRead, User } from '../../../models/index.js';
import logger from '../../../config/logger.js';

// Helper to normalize recipients input to array of user IDs or 'all'
const normalizeRecipients = async (recipients: any): Promise<"all" | string[] | []> => {
  if (!recipients || recipients === "all") return "all";
  if (Array.isArray(recipients) && recipients.length === 0) return [];

  // If array of UUIDs (ids)
  const looksLikeUUID = (s: unknown) => typeof s === "string" && /^[0-9a-fA-F-]{36}$/.test(s);
  if (Array.isArray(recipients) && recipients.every((r) => looksLikeUUID(r))) {
    return recipients as string[];
  }

  // Assume array of usernames -> map to user IDs
  if (Array.isArray(recipients)) {
    const users = await (User as any).findAll({
      where: { username: { [Op.in]: recipients } },
      attributes: ["id", "username"],
    });
    return users.map((u: any) => u.id);
  }

  return "all";
};

export const listMyNotifications = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.id;
    const now = new Date();

    const notifications = await (Notification as any).findAll({
      where: {
        [Op.and]: [
          // target audience
          {
            [Op.or]: [
              { recipients: "all" },
              sequelize.where(sequelize.col("recipients"), {
                [Op.like]: `%%"${userId}"%`,
              }),
            ],
          },
          // not expired
          {
            [Op.or]: [{ expires_at: null }, { expires_at: { [Op.gt]: now } }],
          },
        ],
      },
      include: [
        {
          model: NotificationRead as any,
          as: "reads",
          where: { user_id: userId },
          required: false,
          attributes: ["id", "read_at", "user_id"],
        },
        {
          model: User as any,
          as: "sender",
          attributes: ["id", "username", "name", "role"],
        },
      ],
      order: [["created_at", "DESC"]],
    });

    const data = (notifications as any[]).map((n: any) => ({
      id: n.id,
      title: n.title,
      message: n.message,
      type: n.type,
      priority: n.priority,
      sender: n.sender
        ? { id: n.sender.id, name: n.sender.name, username: n.sender.username, role: n.sender.role }
        : undefined,
      recipients: n.recipients, // 'all' or array of userIds
      createdAt: n.created_at,
      expiresAt: n.expires_at,
      read: Array.isArray(n.reads) && n.reads.length > 0,
    }));

    return res.json({ success: true, data: { notifications: data } });
  } catch (error: any) {
    logger.error("Error listing notifications:", error);
    return res.status(500).json({ success: false, message: "Failed to list notifications" });
  }
};

export const getUnreadCount = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.id;
    const now = new Date();

    const notifications = await (Notification as any).findAll({
      where: {
        [Op.and]: [
          {
            [Op.or]: [
              { recipients: "all" },
              sequelize.where(sequelize.col("recipients"), { [Op.like]: `%%"${userId}"%` }),
            ],
          },
          { [Op.or]: [{ expires_at: null }, { expires_at: { [Op.gt]: now } }] },
        ],
      },
      include: [
        {
          model: NotificationRead as any,
          as: "reads",
          where: { user_id: userId },
          required: false,
          attributes: ["id"],
        },
      ],
      attributes: ["id"],
    });

    const unread = (notifications as any[]).filter((n: any) => !n.reads || n.reads.length === 0).length;
    return res.json({ success: true, data: { unread } });
  } catch (error: any) {
    logger.error("Error getting unread count:", error);
    return res.status(500).json({ success: false, message: "Failed to get unread count" });
  }
};

export const markAsRead = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.id;
    const { id } = (req as any).params; // notification id

    const notif = await (Notification as any).findByPk(id);
    if (!notif) {
      return res.status(404).json({ success: false, message: "Notification not found" });
    }

    // ensure user is target
    const target =
      notif.recipients === "all" || (Array.isArray(notif.recipients) && notif.recipients.includes(userId));
    if (!target) {
      return res.status(403).json({ success: false, message: "Not allowed" });
    }

    await (NotificationRead as any).findOrCreate({
      where: { notification_id: id, user_id: userId },
      defaults: { notification_id: id, user_id: userId, read_at: new Date() },
    });

    return res.json({ success: true });
  } catch (error: any) {
    logger.error("Error marking notification as read:", error);
    return res.status(500).json({ success: false, message: "Failed to mark as read" });
  }
};

export const markAllAsRead = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user.id;
    const now = new Date();

    // Get all relevant notification IDs
    const notifications = await (Notification as any).findAll({
      where: {
        [Op.and]: [
          {
            [Op.or]: [
              { recipients: "all" },
              sequelize.where(sequelize.col("recipients"), { [Op.like]: `%%"${userId}"%` }),
            ],
          },
          { [Op.or]: [{ expires_at: null }, { expires_at: { [Op.gt]: now } }] },
        ],
      },
      attributes: ["id"],
    });

    const ids = (notifications as any[]).map((n: any) => n.id);
    if (ids.length === 0) return res.json({ success: true });

    // Bulk create reads with ignore duplicates
    const rows = ids.map((id: any) => ({ notification_id: id, user_id: userId, read_at: new Date() }));
    await (NotificationRead as any).bulkCreate(rows, { ignoreDuplicates: true });

    return res.json({ success: true, data: { count: ids.length } });
  } catch (error: any) {
    logger.error("Error marking all notifications as read:", error);
    return res.status(500).json({ success: false, message: "Failed to mark all as read" });
  }
};

export const createNotification = async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    // Only admins (super_admin, co_admin) allowed; assume middleware verified but double-check
    if (!["super_admin", "co_admin"].includes(user.role)) {
      return res
        .status(403)
        .json({ success: false, message: "You do not have permission to create notifications" });
    }

    const { title, message, type = "info", priority = "medium", recipients = "all", expiresAt } = (req as any).body;
    if (!title || !message) {
      return res.status(400).json({ success: false, message: "title and message are required" });
    }

    const normalizedRecipients = await normalizeRecipients(recipients);

    const notification = await (Notification as any).create({
      title,
      message,
      type,
      priority,
      sender_id: user.id,
      recipients: normalizedRecipients === "all" ? "all" : normalizedRecipients,
      expires_at: expiresAt ? new Date(expiresAt) : null,
    });

    // Broadcast via socket
    const io = (req as any).app.get("io");
    if (io) {
      const payload = {
        id: notification.id,
        title: notification.title,
        message: notification.message,
        type: notification.type,
        priority: notification.priority,
        sender: user.name,
        recipients: recipients,
        createdAt: notification.created_at,
        expiresAt: notification.expires_at,
      };

      if (normalizedRecipients === "all") {
        io.emit("notification:new", payload);
        io.emit("notification:new:v2", { success: true, data: payload, timestamp: new Date().toISOString() });
      } else if (Array.isArray(normalizedRecipients)) {
        (normalizedRecipients as string[]).forEach((uid) => {
          io.to(`user:${uid}`).emit("notification:new", payload);
          io.to(`user:${uid}`).emit("notification:new:v2", {
            success: true,
            data: payload,
            timestamp: new Date().toISOString(),
          });
        });
      }
    }

    return res.status(201).json({ success: true, data: { notification } });
  } catch (error: any) {
    logger.error("Error creating notification:", error);
    return res.status(500).json({ success: false, message: "Failed to create notification" });
  }
};

export const deleteNotification = async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!["super_admin", "co_admin"].includes(user.role)) {
      return res
        .status(403)
        .json({ success: false, message: "You do not have permission to delete notifications" });
    }

    const { id } = (req as any).params;
    const notif = await (Notification as any).findByPk(id);
    if (!notif) return res.status(404).json({ success: false, message: "Notification not found" });

    await (NotificationRead as any).destroy({ where: { notification_id: id } });
    await notif.destroy();

    return res.json({ success: true });
  } catch (error: any) {
    logger.error("Error deleting notification:", error);
    return res.status(500).json({ success: false, message: "Failed to delete notification" });
  }
};
