import { Request, Response } from "express";
import { UnreadCountService } from "../services/UnreadCountService.js";
import { ConversationService } from "../services/ConversationService.js";
import { MessageService } from "../services/MessageService.js";
import { sanitizePaginationParams, sanitizeConversationId, sanitizeMessageIds } from "../utils/inputSanitization.js";
import { buildConversationDto } from "../utils/messagingShared.js";
import logger from "../config/logger.js";

/**
 * Simplified Messaging Controller - Uses extracted services
 * Reduced from 1,034 lines to ~200 lines by extracting business logic
 */

// Timing utilities for slow query logging
const SLOW_QUERY_MS = Number(process.env.MESSAGING_SLOW_MS ?? 300);
const nowNs = () => process.hrtime.bigint();
const msSince = (startNs: bigint) => Number((process.hrtime.bigint() - startNs) / 1000000n);

/**
 * Get all conversations for the authenticated user
 */
export const getConversations = async (req: Request | any, res: Response | any) => {
  try {
    const t0 = nowNs();
    const userId = (req as any).user.id;

    // Pagination params
    const { limit: rawLimit } = sanitizePaginationParams(undefined, (req as any).query?.limit);
    const limit = Math.min(Math.max(rawLimit || 20, 1), 50);
    const cursor = (req as any).query?.cursor as string | undefined;

    // Use ConversationService for business logic
    const { conversations, nextCursor } = await ConversationService.getPaginatedConversations(
      userId,
      limit,
      cursor
    );

    // Format conversations for response
    const formattedConversations = conversations.map((conv) => {
      return buildConversationDto({
        conversationId: conv.id,
        otherParticipant: conv.otherParticipant || null,
        lastMessage: null, // Can be enhanced to include last message
        lastMessageAt: conv.last_message_at,
        updatedAt: conv.updated_at,
        unreadCount: conv.unreadCount || 0,
      });
    });

    const durationMs = msSince(t0);
    if (durationMs > SLOW_QUERY_MS) {
      logger.warn("[getConversations] slow response", {
        userId,
        durationMs,
        returned: formattedConversations.length,
        limit,
        hasCursor: !!cursor,
      });
    }

    return res.json({ success: true, data: { conversations: formattedConversations, nextCursor } });
  } catch (error: any) {
    logger.error("Error fetching conversations:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch conversations" });
  }
};

/**
 * Get unread count for navbar badges
 */
export const getUnreadCount = async (req: Request | any, res: Response | any) => {
  try {
    const t0 = nowNs();
    const userId = (req as any).user.id;

    // Use UnreadCountService for business logic
    const result = await UnreadCountService.getUserUnreadCounts(userId);

    const durationMs = msSince(t0);
    if (durationMs > SLOW_QUERY_MS) {
      logger.warn("[getUnreadCount] slow response", { userId, durationMs, total: result.total });
    }

    return res.json({ success: true, data: result });
  } catch (error: any) {
    logger.error("Error computing unread count:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch unread count" });
  }
};

/**
 * Send a new message
 */
export const sendMessage = async (req: Request | any, res: Response | any) => {
  try {
    const senderId = (req as any).user.id;
    const senderRole = (req as any).user.role;

    // Use MessageService for business logic
    const messageData = {
      recipientId: (req as any).body?.recipientId,
      content: (req as any).body?.content,
      conversationId: (req as any).body?.conversationId,
      clientTimestamp: (req as any).body?.clientTimestamp,
      messageHash: (req as any).body?.messageHash,
      tempId: (req as any).body?.tempId,
    };

    const result = await MessageService.sendMessage(senderId, senderRole, messageData);

    // Determine response status based on whether it's a duplicate
    const statusCode = result.isDuplicate ? 200 : 201;
    const responseData = {
      message: {
        id: result.id,
        content: result.content,
        timestamp: result.created_at,
        sender: result.sender,
        senderType: result.sender_type,
        conversationId: result.conversationId,
        sequence: result.sequence,
        tempId: result.tempId,
      },
      conversationId: result.conversationId,
      ...(result.isDuplicate && { isDuplicate: true }),
    };

    return res.status(statusCode).json({
      success: true,
      data: responseData
    });
  } catch (error: any) {
    logger.error("Error sending message:", error);

    // Handle specific error types
    if (error.message.includes("blocked") || error.message.includes("Rate limit")) {
      return res.status(429).json({
        success: false,
        error: error.message
      });
    }

    if (error.message.includes("not found") || error.message.includes("Access denied")) {
      return res.status(error.message.includes("not found") ? 404 : 403).json({
        success: false,
        error: error.message
      });
    }

    if (error.message.includes("Invalid") || error.message.includes("required")) {
      return res.status(400).json({
        success: false,
        error: error.message
      });
    }

    return res.status(500).json({
      success: false,
      error: process.env.NODE_ENV === "production" ? "Failed to send message" : error.message
    });
  }
};

/**
 * Get messages for a specific conversation
 */
export const getMessages = async (req: Request | any, res: Response | any) => {
  try {
    const t0 = nowNs();
    const { conversationId } = (req as any).params;
    const userId = (req as any).user.id;
    const { page, limit } = sanitizePaginationParams((req as any).query?.page, (req as any).query?.limit);
    const before = (req as any).query?.before as string | undefined;

    // Use MessageService for business logic
    const result = await MessageService.getMessages(conversationId, userId, page, limit, before);

    const durationMs = msSince(t0);
    if (durationMs > SLOW_QUERY_MS) {
      logger.warn("[getMessages] slow response", {
        userId,
        conversationId,
        durationMs,
        returned: result.messages.length,
        limit,
        hasBefore: !!before,
      });
    }

    return res.json({
      success: true,
      data: result
    });
  } catch (error: any) {
    logger.error("Error fetching messages:", error);

    // Handle specific error types
    if (error.message.includes("Access denied")) {
      return res.status(403).json({
        success: false,
        error: error.message
      });
    }

    return res.status(500).json({
      success: false,
      error: "Failed to fetch messages"
    });
  }
};

/**
 * Mark messages as read
 */
export const markAsRead = async (req: Request | any, res: Response | any) => {
  try {
    const { conversationId: rawConversationId } = (req as any).params;
    const { messageIds: rawMessageIds } = (req as any).body || {};
    const userId = (req as any).user.id;

    // Validate inputs
    let conversationId: string;
    let messageIds: string[];
    try {
      conversationId = sanitizeConversationId(rawConversationId) as any;
      messageIds = sanitizeMessageIds(rawMessageIds) as any;
    } catch (e: any) {
      return res.status(400).json({ success: false, error: e?.message || "Invalid input" });
    }

    if (!messageIds || !Array.isArray(messageIds)) {
      return res.status(400).json({ success: false, error: "messageIds array is required" });
    }

    // Use MessageService for business logic
    const result = await MessageService.markAsRead(conversationId, userId, messageIds);

    // Emit socket event for real-time updates
    try {
      const io = (req as any).app.get("io");
      if (io && result.messageIds.length > 0) {
        io.to(`conversation:${conversationId}`).emit("message:read", {
          userId,
          messageIds: result.messageIds,
          conversationId,
          readAt: new Date().toISOString(),
        });
      }
    } catch (e: any) {
      logger.warn("Failed to emit message:read event", { error: e?.message });
    }

    return res.json({
      success: true,
      data: result
    });
  } catch (error: any) {
    logger.error("Error marking messages as read:", error);

    // Handle specific error types
    if (error.message.includes("Access denied")) {
      return res.status(403).json({
        success: false,
        error: error.message
      });
    }

    return res.status(500).json({
      success: false,
      error: "Failed to mark messages as read"
    });
  }
};

/**
 * Admin endpoint to check unread count consistency
 */
export const checkUnreadConsistency = async (req: Request | any, res: Response | any) => {
  try {
    const userId = (req as any).user.id;
    const { conversationId } = (req as any).query || {};

    // Use UnreadCountService for business logic
    const result = await UnreadCountService.checkConsistency(userId, conversationId as string);

    return res.json({
      success: true,
      data: result
    });
  } catch (error: any) {
    logger.error("Error checking unread consistency:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to check consistency"
    });
  }
};

/**
 * Legacy endpoint - get messages by conversation (for backward compatibility)
 */
export const getMessagesByConversation = async (req: Request | any, res: Response | any) => {
  try {
    const { conversationId } = (req as any).params;
    const userId = (req as any).user.id;

    // Validate access
    const hasAccess = await ConversationService.validateConversationAccess(conversationId, userId);
    if (!hasAccess) {
      return res.status(403).json({ success: false, error: "Access denied to this conversation" });
    }

    // Get conversation details
    const conversation = await ConversationService.getConversationDetails(conversationId, userId, true);

    return res.json({
      success: true,
      data: conversation
    });
  } catch (error: any) {
    logger.error("Error getting conversation details:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to get conversation details"
    });
  }
};

export default {
  getConversations,
  getUnreadCount,
  sendMessage,
  getMessages,
  markAsRead,
  checkUnreadConsistency,
  getMessagesByConversation
};