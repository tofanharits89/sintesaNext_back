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
 *
 * @query limit   Optional. Number of conversations to return. Default 20, max 50.
 * @query cursor  Optional. ISO timestamp string. Returns conversations with last_message_at < cursor.
 *
 * @details
 * - Ordering: last_message_at DESC (latest conversations first).
 * - Pagination: cursor-based using last_message_at; provide `nextCursor` from response to fetch next page.
 * - Projection: returns a lightweight shape suitable for list views:
 *   {
 *     id: string,
 *     otherParticipant: { id, username, name, role } | null,
 *     lastMessage: { id, content, timestamp, sender: { id, username, name } } | null,
 *     lastMessageAt: ISOString,
 *     updatedAt: ISOString,
 *     unread_count: number
 *   }
 * - Deep includes are avoided; participants and last message are fetched via targeted queries.
 *
 * @example Request (first page)
 *   GET /api/v1/messaging/conversations?limit=20
 *
 * @example Request (next page with cursor)
 *   GET /api/v1/messaging/conversations?limit=20&cursor=2025-09-04T07:35:12.000Z
 *
 * @example Response
 *   {
 *     "success": true,
 *     "data": {
 *       "conversations": [
 *         {
 *           "id": "c-123",
 *           "otherParticipant": { "id": "u-2", "username": "jane", "name": "Jane" },
 *           "lastMessage": { "id": "m-9", "content": "Hi", "timestamp": "2025-09-04T07:35:12.000Z", "sender": { "id": "u-2", "username": "jane", "name": "Jane" } },
 *           "lastMessageAt": "2025-09-04T07:35:12.000Z",
 *           "updatedAt": "2025-09-04T07:35:12.000Z",
 *           "unread_count": 1
 *         }
 *       ],
 *       "nextCursor": "2025-09-01T10:00:00.000Z"
 *     }
 *   }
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
 * @params conversationId - UUID of the conversation
 * @query page   Optional. Page number for offset pagination (default: 1)
 * @query limit  Optional. Messages per page (default: 50, max: 100)
 * @query before Optional. ISO timestamp; returns messages with created_at < before. Works with DESC order.
 *
 * @details
 * - Ordering: created_at DESC (latest first).
 * - Pagination: supports both page/limit (offset) and `before` for cursor-based paging.
 * - Response includes `pagination.nextBefore` for fetching older messages on DESC timelines.
 *
 * @example Request (latest messages)
 *   GET /api/v1/messaging/conversations/c-123/messages?limit=50
 *
 * @example Request (older messages with cursor)
 *   GET /api/v1/messaging/conversations/c-123/messages?limit=50&before=2025-09-04T07:35:12.000Z
 *
 * @example Response
 *   {
 *     "success": true,
 *     "data": {
 *       "messages": [
 *         {
 *           "id": "m-9",
 *           "content": "Hi",
 *           "timestamp": "2025-09-04T07:35:12.000Z",
 *           "sender": { "id": "u-2", "username": "jane", "name": "Jane", "role": "user" },
 *           "senderType": "user",
 *           "isRead": false,
 *           "readAt": null,
 *           "isOpened": false,
 *           "openedAt": null,
 *           "isDelivered": true,
 *           "deliveredAt": "2025-09-04T07:35:15.000Z"
 *         }
 *       ],
 *       "pagination": {
 *         "page": 1,
 *         "limit": 50,
 *         "total": 200,
 *         "hasMore": true,
 *         "nextBefore": "2025-09-01T09:00:00.000Z"
 *       }
 *     }
 *   }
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
