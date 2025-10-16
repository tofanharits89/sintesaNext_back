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
  validateUnreadCount,
  validateUserUnreadCounts,
  fixUnreadCount,
  getMessagesBySequence,
  getNextUnreadSequence,
  validateSequenceContinuity,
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

/**
 * @route GET /api/v1/messaging/admin/validate/unread
 * @desc Validate unread counts for all user conversations
 * @access Private (Admin debugging)
 */
router.get("/admin/validate/unread", validateUserUnreadCounts);

/**
 * @route GET /api/v1/messaging/conversations/:conversationId/validate-unread
 * @desc Validate unread count for specific conversation
 * @access Private
 */
router.get("/conversations/:conversationId/validate-unread", validateUnreadCount);

/**
 * @route POST /api/v1/messaging/conversations/:conversationId/fix-unread
 * @desc Fix unread count for conversation (if drifted)
 * @access Private
 */
router.post("/conversations/:conversationId/fix-unread", fixUnreadCount);

/**
 * @route GET /api/v1/messaging/conversations/:conversationId/messages/by-sequence
 * @desc Get messages by sequence range (Phase 4 - Reliable ordering)
 * @access Private
 * @query fromSequence - Start from this sequence number (default: 0)
 * @query limit - Number of messages (default: 25, max: 100)
 * @query descending - Order descending instead of ascending (default: false)
 */
router.get("/conversations/:conversationId/messages/by-sequence", getMessagesBySequence);

/**
 * @route GET /api/v1/messaging/conversations/:conversationId/next-unread-sequence
 * @desc Get next unread message sequence for conversation
 * @access Private
 */
router.get("/conversations/:conversationId/next-unread-sequence", getNextUnreadSequence);

/**
 * @route GET /api/v1/messaging/conversations/:conversationId/validate-sequence
 * @desc Validate sequence continuity (admin debugging)
 * @access Private
 */
router.get("/conversations/:conversationId/validate-sequence", validateSequenceContinuity);

export default router;

