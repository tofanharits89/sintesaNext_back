/**
 * MessageController - Thin HTTP layer for message operations
 * Refactored from messaging.controller.ts following Phase 2 plan
 * Uses facade pattern to maintain API compatibility
 */

import { Request, Response } from "express";
import crypto from "crypto";
import { Op, QueryTypes } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import sequelize from "../../../config/sequelize.js";
import { Conversation, Message, ConversationParticipant, User } from "../../../models/index.js";
import logger from "../../../config/logger.js";
import {
  buildConversationDto,
  buildLastMessageFromRow,
  parseStatusField,
  isAdmin,
  canMessageRole,
} from "../../../utils/messagingShared.js";
import {
  recalculateUnreadCount,
  syncUnreadCount,
  decrementUnreadCount,
  initializeUnreadCounters,
  incrementUnreadCount,
} from "../../../utils/unreadCountManager.js";
import { rateLimiter } from "../../../services/rate-limiting/rateLimitService.js";
import ValidationService from "../services/ValidationService.js";
import MessageService from "../services/messageService.js";
import UnreadValidationService from "../services/unreadValidationService.js";
import SequenceService from "../services/sequenceService.js";

// Timing utilities for slow query logging (preserved behavior)
const SLOW_QUERY_MS = Number(process.env.MESSAGING_SLOW_MS ?? 300);
const nowNs = () => process.hrtime.bigint();
const msSince = (startNs: bigint) => Number((process.hrtime.bigint() - startNs) / 1000000n);

// Helper: verify if a user participates in a conversation (supports legacy schema)
async function isUserParticipant(conversationId: string, userId: string): Promise<boolean> {
  // Modern schema: ConversationParticipant
  const participant = await (ConversationParticipant as any).findOne({
    where: { conversation_id: conversationId, user_id: userId },
  });
  if (participant) return true;

  // Legacy schema: conversations.participant1_id / participant2_id (best-effort)
  try {
    const conv = await (Conversation as any).findByPk(conversationId, {
      attributes: ["id", "participant1_id", "participant2_id"],
      raw: true,
    });
    if (conv && (conv as any).participant1_id === userId) return true;
    if (conv && (conv as any).participant2_id === userId) return true;
  } catch {
    // ignore, legacy columns may not exist
  }
  return false;
}

// Helper function to generate message hash for deduplication
const generateMessageHash = (
  content: string,
  senderId: string,
  clientTimestamp?: string | number | null,
): string => {
  const data = `${content}:${senderId}:${clientTimestamp || Date.now()}`;
  return crypto.createHash("sha256").update(data).digest("hex").substring(0, 32);
};

/**
 * MessageController - Thin HTTP handlers only
 */
export class MessageController {
  private static validationService = new ValidationService();

  /**
   * Send a new message with enhanced validation and ordering
   */
  static async sendMessage(req: Request | any, res: Response | any): Promise<void> {
    try {
      const {
        recipientId: rawRecipientId,
        content: rawContent,
        conversationId: rawConversationId,
        clientTimestamp,
        messageHash,
        tempId,
      } = (req as any).body || {};
      const senderId = (req as any).user.id;

      // Validate user session
      if (!senderId) {
        logger.error("Invalid user session in sendMessage REST API", {
          hasUser: !!(req as any).user,
          userId: senderId,
        });
        res.status(401).json({ success: false, error: "Invalid user session" });
        return;
      }

      // Block and rate limit checks
      const blockStatus = await rateLimiter.isBlocked(senderId);
      if (blockStatus.blocked) {
        res.status(429).json({
          success: false,
          error: "You are temporarily blocked from sending messages",
          blockReason: blockStatus.reason,
          expiresAt: blockStatus.expiresAt,
          expiresIn: blockStatus.expiresIn,
        });
        return;
      }

      const rateLimit = await rateLimiter.checkMessageRateLimit(senderId);
      if (!rateLimit.allowed) {
        res.status(429).json({
          success: false,
          error: "Rate limit exceeded",
          resetTime: rateLimit.resetTime,
          current: rateLimit.current,
          limit: rateLimit.limit,
        });
        return;
      }

      // Sanitize/validate inputs
      let content: string, recipientId: string | undefined, conversationId: string | undefined;
      try {
        content = this.validationService.sanitizeMessageContent(rawContent);
        recipientId = rawRecipientId ? (this.validationService.sanitizeUserId(rawRecipientId) as any) : undefined;
        conversationId = rawConversationId
          ? (this.validationService.sanitizeConversationId(rawConversationId) as any)
          : undefined;
        logger.debug("Sanitized inputs", { content: content?.length, recipientId, conversationId });
      } catch (e: any) {
        logger.error("Input sanitization failed", {
          error: e?.message,
          rawRecipientId,
          rawConversationId,
        });
        res.status(400).json({ success: false, error: e?.message });
        return;
      }

      // Validate message send parameters
      const validation = this.validationService.validateMessageSendParams({
        recipientId,
        content,
        conversationId,
      });
      if (!validation.valid) {
        res.status(400).json({ success: false, error: validation.error });
        return;
      }

      // Validate UUID format
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuidRegex.test(senderId)) {
        logger.error("Invalid senderId UUID format", { senderId });
        res.status(400).json({ success: false, error: "Invalid user ID format" });
        return;
      }
      if (recipientId && !uuidRegex.test(recipientId)) {
        logger.error("Invalid recipientId UUID format", { recipientId });
        res.status(400).json({ success: false, error: "Invalid recipient ID format" });
        return;
      }

      // Spam check (temporarily disabled for testing)
      // const spamCheck = await rateLimiter.checkSpam(senderId, content);
      // if (spamCheck.isSpam) {
      //   return res.status(400).json({ success: false, error: "Message flagged as spam", reason: spamCheck.reason, details: spamCheck });
      // }

      // Deduplication by message hash
      const finalMessageHash = messageHash || generateMessageHash(content, senderId, clientTimestamp);
      if (finalMessageHash) {
        const existingMessage = await (Message as any).findOne({
          where: { message_hash: finalMessageHash },
        });
        if (existingMessage) {
          const fullMessage = await (Message as any).findByPk(existingMessage.id, {
            include: [{ model: User, as: "sender", attributes: ["id", "username", "name", "role"] }],
          });
          res.status(200).json({
            success: true,
            data: {
              message: {
                id: (fullMessage as any).id,
                content: (fullMessage as any).content,
                timestamp: (fullMessage as any).created_at,
                sender: (fullMessage as any).sender,
                senderType: (fullMessage as any).sender_type,
                conversationId: (fullMessage as any).conversation_id,
                tempId,
              },
              conversationId: (fullMessage as any).conversation_id,
              isDuplicate: true,
            },
          });
          return;
        }
      }

      // Validate recipient and role policy
      let recipient: any = null;
      if (recipientId) {
        recipient = await (User as any).findByPk(recipientId);
        if (!recipient) {
          res.status(400).json({ success: false, error: "Recipient not found" });
          return;
        }
        if (!canMessageRole((req as any).user.role, (recipient as any).role)) {
          res
            .status(403)
            .json({ success: false, error: "You can only send messages to admin users" });
          return;
        }
      }

      // Find or create conversation
      let conversation: any;
      if (conversationId) {
        conversation = await (Conversation as any).findByPk(conversationId);
        if (!conversation) {
          res.status(404).json({ success: false, error: "Conversation not found" });
          return;
        }
        const isParticipant = await (ConversationParticipant as any).findOne({
          where: { conversation_id: conversationId, user_id: senderId },
        });
        if (!isParticipant) {
          res
            .status(403)
            .json({ success: false, error: "Access denied to this conversation" });
          return;
        }
      } else {
        const existingParticipants = await (ConversationParticipant as any).findAll({
          attributes: ["conversation_id"],
          where: { user_id: { [Op.in]: [senderId, recipientId] } },
          group: ["conversation_id"],
          having: (sequelize as any).literal("COUNT(DISTINCT user_id) = 2"),
          subQuery: false,
          raw: true,
        });
        if (existingParticipants.length > 0) {
          conversation = await (Conversation as any).findByPk(
            (existingParticipants as any)[0].conversation_id,
          );
        } else {
          // Validate required IDs before creating conversation
          if (!senderId || !recipientId) {
            logger.error("Missing required IDs for conversation creation", { senderId, recipientId });
            res.status(400).json({ success: false, error: "Invalid user or recipient ID" });
            return;
          }

          const newId = uuidv4();
          logger.debug("Creating new conversation", { newId, senderId, recipientId });

          // Create conversation with participant columns
          conversation = await (Conversation as any).create({
            id: newId,
            participant1_id: senderId,
            participant2_id: recipientId,
          });
          const senderIsAdmin = ["super_admin", "co_admin"].includes((req as any).user.role);
          const recipientRole = (recipient as any)?.role || "user";
          await (ConversationParticipant as any).bulkCreate([
            {
              id: uuidv4(),
              conversation_id: conversation.id,
              user_id: senderId,
              user_type: senderIsAdmin ? "admin" : "user",
            },
            {
              id: uuidv4(),
              conversation_id: conversation.id,
              user_id: recipientId,
              user_type: ["super_admin", "co_admin"].includes(recipientRole) ? "admin" : "user",
            },
          ]);
          logger.debug("Created conversation participants", {
            conversationId: conversation.id,
            senderId,
            recipientId,
          });
        }
      }

      // Determine recipient_id for existing conversation
      let actualRecipientId: string | null = recipientId as any;
      if (!actualRecipientId && conversationId) {
        const participants = await (ConversationParticipant as any).findAll({
          where: { conversation_id: conversationId },
          attributes: ["user_id"],
        });
        actualRecipientId =
          (participants as any[]).find((p: any) => p.user_id !== senderId)?.user_id || null;
      }
      if (!actualRecipientId) {
        res.status(400).json({ success: false, error: "Could not determine recipient" });
        return;
      }

      // Prevent duplicate: if exact same message exists within 2 seconds, return it
      try {
        const twoSecondsAgo = new Date(Date.now() - 2000);
        const recentDuplicates = await (sequelize as any).query(
          `SELECT id FROM messages
         WHERE conversation_id = ?
         AND sender_id = ?
         AND content = ?
         AND created_at > ?
         LIMIT 1`,
          {
            replacements: [conversation.id, senderId, content.trim(), twoSecondsAgo],
            type: (sequelize as any).QueryTypes.SELECT,
          },
        );

        if (Array.isArray(recentDuplicates) && recentDuplicates.length > 0) {
          const existingId = (recentDuplicates as any)[0].id;
          logger.warn("Duplicate message prevented via REST", { existingId, tempId });
          const fullMessage = await (Message as any).findByPk(existingId, {
            include: [{ model: User, as: "sender", attributes: ["id", "username", "name", "role"] }],
          });
          const recipientUser = await (User as any).findByPk(actualRecipientId, {
            attributes: ["id", "username", "name", "role"],
            raw: true,
          });
          res.status(200).json({
            success: true,
            data: {
              message: {
                id: (fullMessage as any).id,
                content: (fullMessage as any).content,
                timestamp: (fullMessage as any).created_at,
                sender: (fullMessage as any).sender,
                senderType: (fullMessage as any).sender_type,
                conversationId: conversation.id,
                sequence: (fullMessage as any).sequence,
                tempId,
              },
              conversationId: conversation.id,
              otherParticipant: recipientUser,
              isDuplicate: true,
            },
          });
          return;
        }
      } catch (dedupError) {
        logger.debug("Duplicate check error in REST (non-blocking)", {
          error: (dedupError as any).message,
        });
      }

      // Create the message with atomic sequence generation
      logger.debug("Starting message creation transaction", {
        conversationId: conversation.id,
        senderId,
        content: content.substring(0, 20),
      });
      const message = await (sequelize as any)
        .transaction(async (t: any) => {
          const [results] = await (sequelize as any).query(
            `SELECT COALESCE(MAX(sequence), 0) + 1 as next_sequence
         FROM messages
         WHERE conversation_id = :conversationId`,
            {
              replacements: { conversationId: conversation.id },
              transaction: t,
              type: (sequelize as any).QueryTypes.SELECT,
            },
          );
          const sequence = (results as any).next_sequence;
          const newMessage = await (Message as any).create(
            {
              id: uuidv4(),
              conversation_id: conversation.id,
              sender_id: senderId,
              recipient_id: actualRecipientId,
              sender_type: isAdmin((req as any).user.role) ? "admin" : "user",
              content: content.trim(),
              sequence,
              message_hash: finalMessageHash,
              client_timestamp: clientTimestamp ? new Date(clientTimestamp) : null,
              read_status: { [senderId]: new Date().toISOString() },
            },
            { transaction: t },
          );
          logger.debug("Message created successfully", {
            messageId: newMessage.id,
            content: content.substring(0, 20),
          });
          return newMessage;
        })
        .catch((error: any) => {
          logger.error("Transaction failed during message creation", {
            error: error?.message,
            conversationId: conversation.id,
          });
          throw error;
        });

      // Update conversation denormalized fields
      await (conversation as any).update({
        last_message_at: (message as any).created_at,
        last_message_id: (message as any).id,
        updated_at: new Date(),
      });

      // Maintain denormalized unread counters
      try {
        await initializeUnreadCounters(conversation.id, senderId, actualRecipientId);
        await incrementUnreadCount(conversation.id, actualRecipientId, 1);
        if (Math.random() < 0.05) {
          const actualCount = await recalculateUnreadCount(conversation.id, actualRecipientId);
          const [denormRows] = await (sequelize as any).query(
            `SELECT unread_count FROM unread_counters
           WHERE conversation_id = :convId AND user_id = :userId`,
            { replacements: { convId: conversation.id, userId: actualRecipientId } },
          );
          const denormCount =
            Array.isArray(denormRows) && denormRows.length > 0
              ? Number((denormRows as any)[0].unread_count) || 0
              : 0;
          if (Math.abs(actualCount - denormCount) > 1) {
            await syncUnreadCount(conversation.id, actualRecipientId);
            (logger as any).warn("[sendMessage] Periodic sync detected inconsistency", {
              conversationId: conversation.id,
              userId: actualRecipientId,
              denormCount,
              actualCount,
            });
          }
        }
      } catch (e: any) {
        (logger as any).debug("unread_counters table not updated on send (likely absent)", {
          error: e?.message,
        });
      }

      // Load message with sender info
      const fullMessage = await (Message as any).findByPk((message as any).id, {
        include: [{ model: User, as: "sender", attributes: ["id", "username", "name", "role"] }],
      });

      // Fetch recipient info for new conversations
      let recipientInfo = null;
      if (actualRecipientId) {
        const recipientUser = await (User as any).findByPk(actualRecipientId, {
          attributes: ["id", "username", "name", "role"],
          raw: true,
        });
        if (recipientUser) {
          recipientInfo = recipientUser;
        }
      }

      res.status(201).json({
        success: true,
        data: {
          message: {
            id: (fullMessage as any).id,
            content: (fullMessage as any).content,
            timestamp: (fullMessage as any).created_at,
            sender: (fullMessage as any).sender,
            senderType: (fullMessage as any).sender_type,
            conversationId: conversation.id,
            sequence: (fullMessage as any).sequence,
            tempId,
          },
          conversationId: conversation.id,
          otherParticipant: recipientInfo,
        },
      });
// Emit socket events for real-time updates      try {        const io = (req as any).io as Server;        if (io) {          const messageEvent = {            message: {              id: (fullMessage as any).id,              content: (fullMessage as any).content,              timestamp: (fullMessage as any).created_at,              sender: (fullMessage as any).sender,              senderType: (fullMessage as any).sender_type,              conversationId: conversation.id,              sequence: (fullMessage as any).sequence,              tempId,            },            conversationId: conversation.id,          };          // Emit to sender          io.to(`user:${senderId}`).emit(SOCKET_EVENTS.MESSAGE_NEW, messageEvent);          // Emit to recipient if exists          if (actualRecipientId) {            io.to(`user:${actualRecipientId}`).emit(SOCKET_EVENTS.MESSAGE_NEW, messageEvent);          }          logger.debug("Socket events emitted for message", {            messageId: (fullMessage as any).id,            senderId,            recipientId: actualRecipientId,          });        }      } catch (e) {        (logger as any).warn("Failed to emit socket events", { error: e });      }
    } catch (error: any) {
      (logger as any).error("Error sending message:", error);
      res.status(500).json({
        success: false,
        error:
          process.env.NODE_ENV === "production"
            ? "Failed to send message"
            : `Failed to send message: ${error?.message}`,
      });
    }
  }

  /**
   * Get messages for a specific conversation
   */
  static async getMessages(req: Request | any, res: Response | any): Promise<void> {
    try {
      const t0 = nowNs();
      const { conversationId } = (req as any).params;
      const userId = (req as any).user.id;
      const { page, limit } = this.validationService.sanitizePaginationParams(
        (req as any).query?.page,
        (req as any).query?.limit,
      );
      const offset = (page - 1) * limit;
      const before = (req as any).query?.before as string | undefined;

      // Verify access (supports legacy schema)
      const participates = await isUserParticipant(conversationId, userId);
      logger.debug("User participation check", { conversationId, userId, participates });
      if (!participates) {
        res.status(403).json({ success: false, error: "Access denied to this conversation" });
        return;
      }

      const whereClause: any = {
        conversation_id: conversationId,
      };
      if (before) whereClause.created_at = { [Op.lt]: new Date(before) };

      logger.debug("Fetching messages with query", { whereClause, limit, offset, conversationId });

      // Debug: Check what messages exist vs what we're querying
      const totalCount = await (Message as any).count({ where: { conversation_id: conversationId } });
      logger.debug("Total messages in DB for conversation", { conversationId, totalCount });

      const messages = await (Message as any).findAndCountAll({
        where: whereClause,
        order: [["created_at", "DESC"]],
        limit,
        offset,
      });

      // Fetch sender info for all messages (batch query to avoid N+1)
      const senderIds = new Set(messages.rows.map((m: any) => m.sender_id));
      const senders =
        senderIds.size > 0
          ? await (User as any).findAll({
              where: { id: { [Op.in]: Array.from(senderIds) } },
              attributes: ["id", "username", "name", "role"],
              raw: true,
            })
          : [];

      const senderMap = new Map(senders.map((s: any) => [s.id, s]));

      // Add real sender info
      for (const message of messages.rows) {
        const senderInfo = senderMap.get(message.sender_id);
        message.sender = senderInfo || {
          id: message.sender_id,
          username: "Unknown",
          name: "Unknown",
          role: "user",
        };
      }

      logger.debug("Messages query result", {
        count: messages.count,
        returned: messages.rows.length,
        conversationId,
        userId,
        limit,
        offset,
        messageIds: messages.rows.map((m: any) => ({
          id: m.id,
          content: m.content?.substring(0, 20),
          sender_id: m.sender_id,
          has_sender: !!m.sender,
        })),
      });

      const formattedMessages = (messages.rows as any[]).map((message: any) => {
        const isSender = message.sender_id === userId;
        const otherUserId = isSender ? message.recipient_id : message.sender_id;
        const readCheckUserId = isSender ? otherUserId : userId;
        const deliveredCheckUserId = isSender ? otherUserId : userId;

        const readStatus = (message.read_status || {}) as Record<string, string | null | undefined>;
        const deliveredStatus = (message.delivered_status || {}) as Record<
          string,
          string | null | undefined
        >;

        return {
          id: message.id,
          content: message.content,
          timestamp: message.timestamp || message.created_at,
          sender: message.sender,
          senderType: message.sender_type,
          isRead: !!readStatus[readCheckUserId],
          readAt: readStatus[readCheckUserId] || null,
          isDelivered: !!deliveredStatus[deliveredCheckUserId],
          deliveredAt: deliveredStatus[deliveredCheckUserId] || null,
        };
      });

      const durationMs = msSince(t0);
      if (durationMs > SLOW_QUERY_MS) {
        (logger as any).warn("[getMessages] slow response", {
          userId,
          conversationId,
          durationMs,
          returned: formattedMessages.length,
          limit,
          hasBefore: !!before,
        });
      } else {
        (logger as any).debug("[getMessages] timing", {
          durationMs,
          returned: formattedMessages.length,
        });
      }

      res.json({
        success: true,
        data: {
          messages: formattedMessages,
          pagination: {
            page,
            limit,
            total: messages.count,
            hasMore: offset + limit < messages.count,
            nextBefore:
              formattedMessages.length > 0
                ? formattedMessages[formattedMessages.length - 1].timestamp
                : null,
          },
        },
      });
    } catch (error: any) {
      (logger as any).error("Error fetching messages:", error);
      res.status(500).json({ success: false, error: "Failed to fetch messages" });
    }
  }

  /**
   * Mark messages as read
   */
  static async markAsRead(req: Request | any, res: Response | any): Promise<void> {
    try {
      const { conversationId: rawConversationId } = (req as any).params;
      const { messageIds: rawMessageIds } = (req as any).body || {};
      const userId = (req as any).user.id;

      let conversationId: string;
      let messageIds: string[];
      try {
        conversationId = this.validationService.sanitizeConversationId(rawConversationId);
        messageIds = this.validationService.sanitizeMessageIds(rawMessageIds);
      } catch (e: any) {
        res.status(400).json({ success: false, error: e?.message || "Invalid input" });
        return;
      }

      const validation = this.validationService.validateMessageIdsArray(messageIds);
      if (!validation.valid) {
        res.status(400).json({ success: false, error: validation.error });
        return;
      }

      const participates = await isUserParticipant(conversationId, userId);
      if (!participates) {
        res.status(403).json({ success: false, error: "Access denied to this conversation" });
        return;
      }

      const messages = await (Message as any).findAll({
        where: { id: { [Op.in]: messageIds }, conversation_id: conversationId },
      });

      const idsToNotify: string[] = [];
      let newlyReadCount = 0;
      for (const message of messages as any[]) {
        (logger as any).debug(`Processing message ${message.id} for read status update`);
        const readStatus = parseStatusField((message as any).read_status);
        const wasRead = !!readStatus[userId];
        const isRecipient = (message as any).recipient_id === userId;
        if (!wasRead && isRecipient) newlyReadCount += 1;
        if (!wasRead) idsToNotify.push((message as any).id);

        readStatus[userId] = new Date().toISOString();
        (logger as any).debug("Updated read_status for message", { messageId: (message as any).id });
        await (message as any).update({ read_status: readStatus });
      }

      if (newlyReadCount > 0) {
        await decrementUnreadCount(conversationId, userId, newlyReadCount);
        if (Math.random() < 0.1) {
          try {
            const actualCount = await recalculateUnreadCount(conversationId, userId);
            const [denormRows] = await (sequelize as any).query(
              `SELECT unread_count FROM unread_counters
             WHERE conversation_id = :convId AND user_id = :userId`,
              { replacements: { convId: conversationId, userId } },
            );
            const denormCount =
              Array.isArray(denormRows) && denormRows.length > 0
                ? Number((denormRows as any)[0].unread_count) || 0
                : 0;
            if (actualCount !== denormCount) {
              await syncUnreadCount(conversationId, userId);
              (logger as any).warn("[markAsRead] Periodic sync detected inconsistency", {
                conversationId,
                userId,
                denormCount,
                actualCount,
                newlyReadCount,
              });
            }
          } catch (syncError: any) {
            (logger as any).error("[markAsRead] Periodic sync failed", {
              conversationId,
              userId,
              error: syncError?.message,
            });
          }
        }
      }

      try {
        const io = (req as any).app.get("io");
        if (io && Array.isArray(idsToNotify) && idsToNotify.length > 0) {
          io.to(`conversation:${conversationId}`).emit("message:read", {
            userId,
            messageIds: idsToNotify,
            conversationId,
            readAt: new Date().toISOString(),
          });
        }
      } catch (e: any) {
        try {
          (logger as any).warn("[markAsRead] Failed to emit message:read", { error: e?.message });
        } catch {}
      }

      res.json({
        success: true,
        data: { updatedCount: (messages as any[]).length, newlyReadCount, messageIds: idsToNotify },
      });
    } catch (error: any) {
      (logger as any).error("Error marking messages as read:", error);
      res.status(500).json({ success: false, error: "Failed to mark messages as read" });
    }
  }
}

export default MessageController;
