import express from "express";
import { authenticate } from "../middleware/auth.js";
import {
  getConversations,
  getMessages,
  sendMessage,
  markAsRead,
  markAsOpened,
  getUnreadCount,
} from "../controllers/messagingController.js";

const router = express.Router();

// Apply authentication middleware to all routes
router.use(authenticate);

/**
 * @route GET /api/v1/messaging/conversations
 * @desc Get paginated conversations for the authenticated user (cursor-based)
 * @access Private
 */
router.get("/conversations", getConversations);

/**
 * @route GET /api/v1/messaging/unread-count
 * @desc Get total unread count and per-conversation map for the authenticated user
 * @access Private
 */
router.get("/unread-count", getUnreadCount);

/**
 * @route GET /api/v1/messaging/conversations/:conversationId/messages
 * @desc Get messages for a specific conversation with DESC ordering and optional cursor
 * @access Private
 */
router.get("/conversations/:conversationId/messages", getMessages);

/**
 * @route POST /api/v1/messaging/send
 * @desc Send a new message
 * @access Private
 */
router.post("/send", sendMessage);

/**
 * @route PUT /api/v1/messaging/conversations/:conversationId/opened
 * @desc Mark messages as opened
 * @access Private
 */
router.put("/conversations/:conversationId/opened", markAsOpened);

/**
 * @route PUT /api/v1/messaging/conversations/:conversationId/read
 * @desc Mark messages as read
 * @access Private
 */
router.put("/conversations/:conversationId/read", markAsRead);

export default router;

