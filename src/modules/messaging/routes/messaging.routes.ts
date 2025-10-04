import express from "express";
import { authenticate } from '../../../middleware/auth.js';
import { messageRateLimit, generalRateLimit } from '../../../middleware/rateLimitMiddleware.js';
import {
  getConversations,
  getMessages,
  sendMessage,
  markAsRead,
  getUnreadCount,
  checkUnreadConsistency,
} from '../controllers/messaging.controller.js';

const router = express.Router();

// Apply authentication middleware to all routes
router.use(authenticate);

/**
 * @route GET /api/v1/messaging/conversations
 * @desc Get paginated conversations for the authenticated user (cursor-based)
 * @access Private
 */
router.get("/conversations", generalRateLimit('conversations', 60, 30), getConversations);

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
router.get("/conversations/:conversationId/messages", generalRateLimit('messages', 60, 60), getMessages);

/**
 * @route POST /api/v1/messaging/send
 * @desc Send a new message
 * @access Private
 */
router.post("/send", messageRateLimit, sendMessage);



/**
 * @route PUT /api/v1/messaging/conversations/:conversationId/read
 * @desc Mark messages as read
 * @access Private
 */
router.put("/conversations/:conversationId/read", markAsRead);

/**
 * @route GET /api/v1/messaging/admin/consistency-check
 * @desc Check unread count consistency between denormalized table and actual counts
 * @access Private (Admin debugging)
 */
router.get("/admin/consistency-check", checkUnreadConsistency);

export default router;

