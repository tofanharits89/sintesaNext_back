import express from "express";
import { authenticate } from '../../../middleware/auth.js';
import { requireRoleHierarchy } from '../../../middleware/auth.js';
import {
  listMyNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  createNotification,
  deleteNotification,
} from '../controllers/notification.controller.js';

const router = express.Router();

// All routes require auth
router.use(authenticate);

// List my notifications
router.get("/", listMyNotifications);

// Unread count
router.get("/unread-count", getUnreadCount);

// Admin list all notifications (co_admin and super_admin via hierarchy)
router.get("/admin", requireRoleHierarchy("co_admin"), async (req: any, res: any) => {
  try {
    const { Notification, NotificationRead, User } = await import("../../../models/index.js");
    const items = await (Notification as any).findAll({
      include: [
        {
          model: User as any,
          as: "sender",
          attributes: ["id", "username", "name", "role"],
        },
        {
          model: NotificationRead as any,
          as: "reads",
          required: false,
          include: [
            {
              model: User as any,
              as: "user",
              attributes: ["id", "username", "name", "role"],
            },
          ],
        },
      ],
      order: [["created_at", "DESC"]],
    });

    const notifications = (items as any[]).map((item) => {
      const plain = item.get({ plain: true });

      return {
        id: plain.id,
        title: plain.title,
        message: plain.message,
        type: plain.type,
        priority: plain.priority,
        recipients: plain.recipients,
        createdAt: plain.created_at,
        updatedAt: plain.updated_at,
        expiresAt: plain.expires_at,
        sender: plain.sender
          ? {
              id: plain.sender.id,
              username: plain.sender.username,
              name: plain.sender.name,
              role: plain.sender.role,
            }
          : null,
        reads: Array.isArray(plain.reads)
          ? plain.reads.map((read: any) => ({
              id: read.id,
              readAt: read.read_at,
              user: read.user
                ? {
                    id: read.user.id,
                    username: read.user.username,
                    name: read.user.name,
                    role: read.user.role,
                  }
                : null,
            }))
          : [],
      };
    });

    res.json({ success: true, data: { notifications } });
  } catch (e: any) {
    res.status(500).json({ success: false, message: "Failed to list notifications" });
  }
});
// Mark one as read
router.put("/:id/read", markAsRead);

// Mark all as read
router.put("/read/all", markAllAsRead);

// Create (admins only - co_admin and super_admin via hierarchy)
router.post("/", requireRoleHierarchy("co_admin"), createNotification);

// Delete (admins only - co_admin and super_admin via hierarchy)
router.delete("/:id", requireRoleHierarchy("co_admin"), deleteNotification);

export default router;

