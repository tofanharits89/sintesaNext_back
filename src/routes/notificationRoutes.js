import express from "express";
import { authenticate } from "../middleware/auth.js";
import { requireRole } from "../middleware/authorize.js";
import {
  listMyNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  createNotification,
  deleteNotification,
} from "../controllers/notificationController.js";

const router = express.Router();

// All routes require auth
router.use(authenticate);

// List my notifications
router.get("/", listMyNotifications);

// Unread count
router.get("/unread-count", getUnreadCount);

// Admin list all notifications
router.get(
  "/admin",
  requireRole("super_admin", "co_admin"),
  async (req, res) => {
    try {
      const { Notification, NotificationRead, User } = await import(
        "../models/index.js"
      );
      const items = await Notification.findAll({
        include: [
          {
            model: User,
            as: "sender",
            attributes: ["id", "username", "name", "role"],
          },
          {
            model: NotificationRead,
            as: "reads",
            required: false,
            include: [
              {
                model: User,
                as: "user",
                attributes: ["id", "username", "name", "role"],
              },
            ],
          },
        ],
        order: [["created_at", "DESC"]],
      });
      res.json({ success: true, data: { notifications: items } });
    } catch (e) {
      res
        .status(500)
        .json({ success: false, message: "Failed to list notifications" });
    }
  }
);
// Mark one as read
router.put("/:id/read", markAsRead);

// Mark all as read
router.put("/read/all", markAllAsRead);

// Create (admins only)
router.post("/", requireRole("super_admin", "co_admin"), createNotification);

// Delete (admins only)
router.delete(
  "/:id",
  requireRole("super_admin", "co_admin"),
  deleteNotification
);

export default router;
