import express from "express";
import { authenticate } from "../middleware/auth.js";
import {
  getConversations,
  getMessages,
  sendMessage,
  markAsRead,
  markAsOpened,
} from "../controllers/messagingController.js";

const router = express.Router();

// Apply authentication middleware to all routes
router.use(authenticate);

/**
 * @route GET /api/v1/messaging/conversations
 * @desc Get all conversations for the authenticated user
 * @access Private
 */
router.get("/conversations", getConversations);

/**
 * @route GET /api/v1/messaging/conversations/:conversationId/messages
 * @desc Get messages for a specific conversation
 * @access Private
 * @params conversationId - UUID of the conversation
 * @query page - Page number (default: 1)
 * @query limit - Messages per page (default: 50, max: 100)
 */
router.get("/conversations/:conversationId/messages", getMessages);

/**
 * @route POST /api/v1/messaging/send
 * @desc Send a new message
 * @access Private
 * @body {
 *   recipientId?: string, // Required if no conversationId
 *   conversationId?: string, // Required if no recipientId
 *   content: string // Message content
 * }
 */
router.post("/send", sendMessage);

/**
 * @route PUT /api/v1/messaging/conversations/:conversationId/opened
 * @desc Mark messages as opened
 * @access Private
 * @params conversationId - UUID of the conversation
 * @body {
 *   messageIds: string[] // Array of message IDs to mark as opened
 * }
 */
router.put("/conversations/:conversationId/opened", markAsOpened);

/**
 * @route PUT /api/v1/messaging/conversations/:conversationId/read
 * @desc Mark messages as read
 * @access Private
 * @params conversationId - UUID of the conversation
 * @body {
 *   messageIds: string[] // Array of message IDs to mark as read
 * }
 */
router.put("/conversations/:conversationId/read", markAsRead);

export default router;
