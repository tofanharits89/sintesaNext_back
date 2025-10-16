import { Request, Response } from "express";
import { v4 as uuidv4 } from "uuid";
import crypto from "crypto";
import { Op } from "sequelize";
import sequelize from "../../../config/sequelize.js";
import { Conversation, Message, ConversationParticipant, User } from "../../../models/index.js";
import logger from "../../../config/logger.js";
import {
  sanitizePaginationParams,
  sanitizeConversationId,
  sanitizeMessageIds,
  sanitizeMessageContent,
  sanitizeUserId,
} from "../../../utils/inputSanitization.js";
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
import { rateLimiter } from "../../../services/rateLimitService.js";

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

/**
 * Get all conversations for the authenticated user
 * Behavior preserved from src/controllers/messagingController.js
 */
export const getConversations = async (req: Request | any, res: Response | any) => {
  try {
    const t0 = nowNs();
    const userId = (req as any).user.id;

    // Pagination params: default limit 20, cap at 50
    const { limit: rawLimit } = sanitizePaginationParams(undefined, (req as any).query?.limit);
    const limit = Math.min(Math.max(rawLimit || 20, 1), 50);
    const cursor = (req as any).query?.cursor as string | undefined; // ISO timestamp for last_message_at

    // Step 1: Get conversation IDs the user participates in
    const participantRows = await (ConversationParticipant as any).findAll({
      where: { user_id: userId },
      attributes: ["conversation_id"],
      raw: true,
    });
    const allConvIds: any[] = participantRows.map((p: any) => p.conversation_id);
    if (allConvIds.length === 0) {
      return res.json({ success: true, data: { conversations: [], nextCursor: null } });
    }

    // Step 2: Fetch conversations ordered by last_message_at DESC with cursor if provided
    const convWhere: any = { id: { [Op.in]: allConvIds } };
    if (cursor) convWhere.last_message_at = { [Op.lt]: new Date(cursor) };

    const conversations = await (Conversation as any).findAll({
      attributes: ["id", "last_message_at", "updated_at"],
      where: convWhere,
      order: [["last_message_at", "DESC"]],
      limit: limit,
    });

    const conversationIds: any[] = conversations.map((c: any) => c.id);
    if (conversationIds.length === 0) {
      return res.json({ success: true, data: { conversations: [], nextCursor: null } });
    }

    // Step 3: Fetch other participant users for these conversations
    const partRows = await (ConversationParticipant as any).findAll({
      where: { conversation_id: { [Op.in]: conversationIds } },
      attributes: ["conversation_id", "user_id"],
      include: [
        {
          model: User,
          as: "user",
          attributes: ["id", "username", "name", "role"],
        },
      ],
    });
    const otherUserByConv: Record<string, any> = {};
    for (const row of partRows) {
      if ((row as any).user_id !== userId) {
        otherUserByConv[(row as any).conversation_id] = (row as any).user;
      }
    }

    // Step 4: Fetch last message via last_message_id join (fast path)
    const [rowsLast] = await (sequelize as any).query(
      `
      SELECT
        c.id AS conv_id,
        c.last_message_id AS conv_last_msg_id,
        m.id AS msg_id,
        m.content AS msg_content,
        m.created_at AS msg_created_at,
        m.sender_type AS msg_sender_type,
        u.id AS sender_id,
        u.username AS sender_username,
        u.name AS sender_name
      FROM conversations c
      LEFT JOIN messages m ON m.id = c.last_message_id
      LEFT JOIN users u ON u.id = m.sender_id
      WHERE c.id IN (:convIds)
      `,
      { replacements: { convIds: conversationIds } },
    );
    const lastMsgByConv: Record<string, any> = {};
    for (const r of rowsLast as any[]) {
      const lastMsg = buildLastMessageFromRow(r as any);
      lastMsgByConv[(r as any).conv_id] = lastMsg;
    }

    // Step 5: Enhanced unread counts with proper JSON handling and consistency checks
    const unreadCountMap: Record<string, number> = {};
    let usedDenorm = false;

    // Try denormalized unread_counters table first
    try {
      const [rows] = await (sequelize as any).query(
        `SELECT conversation_id, unread_count FROM unread_counters
         WHERE user_id = :userId AND conversation_id IN (:convIds)`,
        { replacements: { userId, convIds: conversationIds } },
      );
      if (Array.isArray(rows) && rows.length > 0) {
        usedDenorm = true;
        (rows as any[]).forEach((r) => {
          unreadCountMap[(r as any).conversation_id] = Math.max(
            0,
            Number((r as any).unread_count) || 0,
          );
        });
      }
    } catch (e) {
      (logger as any).debug("unread_counters table not available, falling back to computed counts");
    }

    // Fallback: compute unread using is_read boolean field
    if (!usedDenorm && conversationIds.length > 0) {
      try {
        const unreadRows = (await (sequelize as any).query(
          `SELECT conversation_id, COUNT(*) as unread_count
           FROM messages
           WHERE conversation_id IN (:convIds)
             AND recipient_id = :userId
             AND is_read = false
             AND is_deleted = false
           GROUP BY conversation_id`,
          {
            replacements: { convIds: conversationIds, userId },
            type: (sequelize as any).QueryTypes.SELECT,
          },
        )) as any[];
        (unreadRows || []).forEach((item: any) => {
          const c = (item as any).conversation_id;
          const n = Math.max(0, parseInt((item as any).unread_count) || 0);
          unreadCountMap[c] = n;
        });
        conversationIds.forEach((convId) => {
          if (!(convId in unreadCountMap)) unreadCountMap[convId] = 0;
        });
      } catch (error: any) {
        (logger as any).warn("Failed to compute unread counts using is_read field", {
          error: error?.message,
        });
        conversationIds.forEach((convId) => {
          unreadCountMap[convId] = 0;
        });
      }
    }

    // Fallback to computed counts with JSON handling (read_status)
    if (!usedDenorm) {
      let unreadCounts: any[] = [];
      try {
        const isPostgres =
          typeof (sequelize as any).getDialect === "function" &&
          (sequelize as any).getDialect() === "postgres";

        const readKeyMissingLiteral = isPostgres
          ? (sequelize as any).literal(`(read_status::jsonb ->> '${userId}') IS NULL`)
          : (sequelize as any).literal(
              `JSON_EXTRACT(CAST(read_status AS JSON), '$."${userId}"') IS NULL`,
            );

        unreadCounts = await (Message as any).findAll({
          attributes: [
            "conversation_id",
            [(sequelize as any).fn("COUNT", (sequelize as any).col("id")), "unread_count"],
          ],
          where: {
            conversation_id: { [Op.in]: conversationIds },
            recipient_id: userId,
            is_deleted: false,
            [Op.or]: [{ read_status: null }, { read_status: {} }, readKeyMissingLiteral],
          },
          group: ["conversation_id"],
          raw: true,
        });
      } catch (readError: any) {
        (logger as any).warn("read_status query failed", { readError });
        unreadCounts = [];
      }
      unreadCounts.forEach((item: any) => {
        unreadCountMap[item.conversation_id] = Math.max(0, parseInt(item.unread_count) || 0);
      });
    }

    // Ensure all conversations have an unread count
    conversationIds.forEach((convId) => {
      if (!(convId in unreadCountMap)) unreadCountMap[convId] = 0;
    });

    // Step 6: Format response with ordering and projection
    const formattedConversations = conversations.map((c: any) => {
      const lm = lastMsgByConv[c.id] || null;
      const dto = buildConversationDto({
        conversationId: c.id,
        otherParticipant: otherUserByConv[c.id] || null,
        lastMessage: lm,
        lastMessageAt: c.last_message_at,
        updatedAt: c.updated_at,
        unreadCount: unreadCountMap[c.id] || 0,
      } as any);
      return dto;
    });

    // Sort by lastMessageAt (most recent first)
    formattedConversations.sort((a: any, b: any) => {
      const aTime = new Date(a.lastMessageAt || a.updatedAt || 0).getTime();
      const bTime = new Date(b.lastMessageAt || b.updatedAt || 0).getTime();
      return bTime - aTime;
    });

    const nextCursor =
      formattedConversations.length > 0
        ? formattedConversations[formattedConversations.length - 1].lastMessageAt
        : null;

    const durationMs = msSince(t0);
    if (durationMs > SLOW_QUERY_MS) {
      (logger as any).warn("[getConversations] slow response", {
        userId,
        durationMs,
        returned: formattedConversations.length,
        limit,
        hasCursor: !!cursor,
      });
    } else {
      (logger as any).debug("[getConversations] timing", {
        durationMs,
        returned: formattedConversations.length,
      });
    }

    return res.json({ success: true, data: { conversations: formattedConversations, nextCursor } });
  } catch (error: any) {
    (logger as any).error("Error fetching conversations:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch conversations" });
  }
};

/**
 * Lightweight unread count for navbar badges
 * Behavior preserved from src/controllers/messagingController.js
 */
export const getUnreadCount = async (req: Request | any, res: Response | any) => {
  try {
    const t0 = nowNs();
    const userId = (req as any).user.id;

    // Get user's accessible conversations first to limit scope
    const participantRows = await (ConversationParticipant as any).findAll({
      where: { user_id: userId },
      attributes: ["conversation_id"],
      raw: true,
    });
    const accessibleConvIds: any[] = participantRows.map((p: any) => p.conversation_id);

    let byConversation: Record<string, number> = {};
    let total = 0;
    let usedDenorm = false;

    // Try to read from denormalized unread_counters table if it exists
    if (accessibleConvIds.length > 0) {
      try {
        const [rows] = await (sequelize as any).query(
          `SELECT conversation_id, unread_count
           FROM unread_counters
           WHERE user_id = :userId AND conversation_id IN (:convIds)`,
          { replacements: { userId, convIds: accessibleConvIds } },
        );
        if (Array.isArray(rows) && rows.length > 0) {
          usedDenorm = true;
          let needsSync = false;
          const denormCounts: Record<string, number> = {};

          (rows as any[]).forEach((r) => {
            const c = (r as any).conversation_id;
            const n = Math.max(0, Number((r as any).unread_count) || 0);
            denormCounts[c] = n;
            byConversation[c] = n;
            total += n;
          });

          // Ensure all accessible conversations have a count (default to 0)
          accessibleConvIds.forEach((convId) => {
            if (!(convId in byConversation)) byConversation[convId] = 0;
          });

          // Periodic consistency check (sample)
          if (Math.random() < 0.1) {
            (logger as any).debug("[getUnreadCount] Running consistency check", { userId });
            const sampleConvIds = accessibleConvIds.slice(0, Math.min(3, accessibleConvIds.length));
            for (const convId of sampleConvIds) {
              try {
                const actualCount = await recalculateUnreadCount(convId, userId);
                const denormCount = denormCounts[convId] || 0;
                if (actualCount !== denormCount) {
                  (logger as any).warn("[getUnreadCount] Stale data detected, syncing", {
                    userId,
                    conversationId: convId,
                    denormCount,
                    actualCount,
                  });
                  await syncUnreadCount(convId, userId);
                  byConversation[convId] = actualCount;
                  total = total - denormCount + actualCount;
                  needsSync = true;
                }
              } catch (syncError: any) {
                (logger as any).error("[getUnreadCount] Sync error", {
                  userId,
                  convId,
                  error: syncError?.message,
                });
              }
            }
            if (needsSync)
              (logger as any).info("[getUnreadCount] Corrected stale unread counts", {
                userId,
                total,
              });
          }

          const durationMs = msSince(t0);
          if (durationMs > SLOW_QUERY_MS) {
            (logger as any).warn("[getUnreadCount] slow response (denorm)", {
              userId,
              durationMs,
              total,
            });
          }
          return res.json({ success: true, data: { total, byConversation } });
        }
      } catch (e: any) {
        (logger as any).debug("unread_counters table not available, computing on the fly", {
          error: e?.message,
        });
      }
    }

    // Fallback: compute unread with improved JSON handling
    if (!usedDenorm && accessibleConvIds.length > 0) {
      let unreadCounts: any[] = [];
      // Dialect-specific JSON checks prepared once for both branches
      const isPostgres =
        typeof (sequelize as any).getDialect === "function" &&
        (sequelize as any).getDialect() === "postgres";
      const openedKeyMissingLiteral = isPostgres
        ? (sequelize as any).literal(`(opened_status::jsonb ->> '${userId}') IS NULL`)
        : (sequelize as any).literal(
            `JSON_EXTRACT(CAST(opened_status AS JSON), '$."${userId}"') IS NULL`,
          );
      const readKeyMissingLiteral = isPostgres
        ? (sequelize as any).literal(`(read_status::jsonb ->> '${userId}') IS NULL`)
        : (sequelize as any).literal(
            `JSON_EXTRACT(CAST(read_status AS JSON), '$."${userId}"') IS NULL`,
          );
      try {
        // Try opened_status first (preferred method)
        unreadCounts = await (Message as any).findAll({
          attributes: [
            "conversation_id",
            [(sequelize as any).fn("COUNT", (sequelize as any).col("id")), "unread_count"],
          ],
          where: {
            conversation_id: { [Op.in]: accessibleConvIds },
            recipient_id: userId,
            is_deleted: false,
            [Op.or]: [{ opened_status: null }, { opened_status: {} }, openedKeyMissingLiteral],
          },
          group: ["conversation_id"],
          raw: true,
        });
      } catch (openedError: any) {
        (logger as any).debug("opened_status not available, falling back to read_status");
        try {
          unreadCounts = await (Message as any).findAll({
            attributes: [
              "conversation_id",
              [(sequelize as any).fn("COUNT", (sequelize as any).col("id")), "unread_count"],
            ],
            where: {
              conversation_id: { [Op.in]: accessibleConvIds },
              recipient_id: userId,
              is_deleted: false,
              [Op.or]: [{ read_status: null }, { read_status: {} }, readKeyMissingLiteral],
            },
            group: ["conversation_id"],
            raw: true,
          });
        } catch (readError: any) {
          (logger as any).warn("Both opened_status and read_status queries failed", {
            openedError,
            readError,
          });
          unreadCounts = [];
        }
      }

      unreadCounts.forEach((item: any) => {
        const c = item.conversation_id;
        const n = Math.max(0, parseInt(item.unread_count) || 0);
        byConversation[c] = n;
        total += n;
      });

      // Ensure defaults
      accessibleConvIds.forEach((convId) => {
        if (!(convId in byConversation)) byConversation[convId] = 0;
      });
    }

    const durationMs = msSince(t0);
    if (durationMs > SLOW_QUERY_MS) {
      (logger as any).warn("[getUnreadCount] slow response (computed)", {
        userId,
        durationMs,
        total,
      });
    }

    return res.json({ success: true, data: { total, byConversation } });
  } catch (error: any) {
    (logger as any).error("Error computing unread count:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch unread count" });
  }
};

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
 * Send a new message with enhanced validation and ordering
 * Behavior preserved from src/controllers/messagingController.js
 */
export const sendMessage = async (req: Request | any, res: Response | any) => {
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
      return res.status(401).json({ success: false, error: "Invalid user session" });
    }

    // Block and rate limit checks
    const blockStatus = await rateLimiter.isBlocked(senderId);
    if (blockStatus.blocked) {
      return res.status(429).json({
        success: false,
        error: "You are temporarily blocked from sending messages",
        blockReason: blockStatus.reason,
        expiresAt: blockStatus.expiresAt,
        expiresIn: blockStatus.expiresIn,
      });
    }

    const rateLimit = await rateLimiter.checkMessageRateLimit(senderId);
    if (!rateLimit.allowed) {
      return res.status(429).json({
        success: false,
        error: "Rate limit exceeded",
        resetTime: rateLimit.resetTime,
        current: rateLimit.current,
        limit: rateLimit.limit,
      });
    }

    // Sanitize/validate inputs
    let content: string, recipientId: string | null, conversationId: string | null;
    try {
      content = sanitizeMessageContent(rawContent);
      recipientId = rawRecipientId ? (sanitizeUserId(rawRecipientId) as any) : null;
      conversationId = rawConversationId
        ? (sanitizeConversationId(rawConversationId) as any)
        : null;
      logger.debug("Sanitized inputs", { content: content?.length, recipientId, conversationId });
    } catch (e: any) {
      logger.error("Input sanitization failed", {
        error: e?.message,
        rawRecipientId,
        rawConversationId,
      });
      return res.status(400).json({ success: false, error: e?.message });
    }

    if (!content || content.trim().length === 0) {
      return res.status(400).json({ success: false, error: "Message content is required" });
    }
    if (!recipientId && !conversationId) {
      return res
        .status(400)
        .json({ success: false, error: "Either recipientId or conversationId is required" });
    }

    // Additional validation for recipientId when provided
    if (recipientId && (typeof recipientId !== "string" || recipientId.trim() === "")) {
      logger.error("Invalid recipientId provided in REST API", {
        recipientId,
        recipientIdType: typeof recipientId,
        senderId,
      });
      return res.status(400).json({ success: false, error: "Invalid recipient ID" });
    }

    // Validate UUID format
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(senderId)) {
      logger.error("Invalid senderId UUID format", { senderId });
      return res.status(400).json({ success: false, error: "Invalid user ID format" });
    }
    if (recipientId && !uuidRegex.test(recipientId)) {
      logger.error("Invalid recipientId UUID format", { recipientId });
      return res.status(400).json({ success: false, error: "Invalid recipient ID format" });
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
        return res.status(200).json({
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
      }
    }

    // Validate recipient and role policy
    let recipient: any = null;
    if (recipientId) {
      recipient = await (User as any).findByPk(recipientId);
      if (!recipient) return res.status(400).json({ success: false, error: "Recipient not found" });
      if (!canMessageRole((req as any).user.role, (recipient as any).role)) {
        return res
          .status(403)
          .json({ success: false, error: "You can only send messages to admin users" });
      }
    }

    // Find or create conversation
    let conversation: any;
    if (conversationId) {
      conversation = await (Conversation as any).findByPk(conversationId);
      if (!conversation)
        return res.status(404).json({ success: false, error: "Conversation not found" });
      const isParticipant = await (ConversationParticipant as any).findOne({
        where: { conversation_id: conversationId, user_id: senderId },
      });
      if (!isParticipant)
        return res
          .status(403)
          .json({ success: false, error: "Access denied to this conversation" });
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
          return res.status(400).json({ success: false, error: "Invalid user or recipient ID" });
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
    if (!actualRecipientId)
      return res.status(400).json({ success: false, error: "Could not determine recipient" });

    // Prevent duplicate: if exact same message exists within 2 seconds, return it
    try {
      const twoSecondsAgo = new Date(Date.now() - 2000);
      const [recentDuplicates] = await (sequelize as any).query(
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
        return res.status(200).json({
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

    return res.status(201).json({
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
  } catch (error: any) {
    (logger as any).error("Error sending message:", error);
    return res.status(500).json({
      success: false,
      error:
        process.env.NODE_ENV === "production"
          ? "Failed to send message"
          : `Failed to send message: ${error?.message}`,
    });
  }
};
/**
 * Get messages for a specific conversation
 * Behavior preserved from src/controllers/messagingController.js
 */
export const getMessages = async (req: Request | any, res: Response | any) => {
  try {
    const t0 = nowNs();
    const { conversationId } = (req as any).params;
    const userId = (req as any).user.id;
    const { page, limit } = sanitizePaginationParams(
      (req as any).query?.page,
      (req as any).query?.limit,
    );
    const offset = (page - 1) * limit;
    const before = (req as any).query?.before as string | undefined; // ISO timestamp or date string

    // Verify access (supports legacy schema)
    const participates = await isUserParticipant(conversationId, userId);
    logger.debug("User participation check", { conversationId, userId, participates });
    if (!participates) {
      return res.status(403).json({ success: false, error: "Access denied to this conversation" });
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

    return res.json({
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
    return res.status(500).json({ success: false, error: "Failed to fetch messages" });
  }
};

/**
 * Mark messages as read
 * Behavior preserved from src/controllers/messagingController.js
 */
export const markAsRead = async (req: Request | any, res: Response | any) => {
  try {
    const { conversationId: rawConversationId } = (req as any).params;
    const { messageIds: rawMessageIds } = (req as any).body || {};
    const userId = (req as any).user.id;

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

    const participates = await isUserParticipant(conversationId, userId);
    if (!participates) {
      return res.status(403).json({ success: false, error: "Access denied to this conversation" });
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

    return res.json({
      success: true,
      data: { updatedCount: (messages as any[]).length, newlyReadCount, messageIds: idsToNotify },
    });
  } catch (error: any) {
    (logger as any).error("Error marking messages as read:", error);
    return res.status(500).json({ success: false, error: "Failed to mark messages as read" });
  }
};

/**
 * Import validation service for unread count validation
 */
import { UnreadValidationService } from "../services/unreadValidationService.js";
import { SequenceService } from "../services/sequenceService.js";

/**
 * Admin endpoint to check unread count consistency
 * Behavior preserved from src/controllers/messagingController.js
 */
export const checkUnreadConsistency = async (req: Request | any, res: Response | any) => {
  try {
    const userId = (req as any).user.id;
    const { conversationId } = (req as any).query || {};

    // Get user's accessible conversations
    const participantRows = await (ConversationParticipant as any).findAll({
      where: { user_id: userId },
      attributes: ["conversation_id"],
      raw: true,
    });
    const accessibleConvIds: any[] = (participantRows as any[]).map((p: any) => p.conversation_id);

    // Filter by specific conversation if provided, otherwise sample first 10
    const targetConvIds: any[] = conversationId
      ? accessibleConvIds.filter((id: any) => id === conversationId)
      : accessibleConvIds.slice(0, 10);

    const results: any[] = [];
    let totalInconsistencies = 0;

    for (const convId of targetConvIds) {
      try {
        const [denormRows] = await (sequelize as any).query(
          `SELECT unread_count FROM unread_counters
           WHERE conversation_id = :convId AND user_id = :userId`,
          { replacements: { convId, userId } },
        );
        const denormCount =
          Array.isArray(denormRows) && denormRows.length > 0
            ? Number((denormRows as any)[0].unread_count) || 0
            : 0;

        const actualCount = await recalculateUnreadCount(convId, userId);

        const isConsistent = denormCount === actualCount;
        if (!isConsistent) totalInconsistencies++;

        results.push({
          conversationId: convId,
          denormalizedCount: denormCount,
          actualCount,
          isConsistent,
          difference: actualCount - denormCount,
        });

        if (!isConsistent) {
          await syncUnreadCount(convId, userId);
          (logger as any).warn("[checkUnreadConsistency] Auto-synced inconsistent count", {
            userId,
            conversationId: convId,
            denormCount,
            actualCount,
          });
        }
      } catch (error: any) {
        results.push({ conversationId: convId, error: error?.message });
      }
    }

    return res.json({
      success: true,
      data: {
        userId,
        totalConversationsChecked: targetConvIds.length,
        totalInconsistencies,
        results,
      },
    });
  } catch (error: any) {
    (logger as any).error("Error checking unread consistency:", error);
    return res.status(500).json({ success: false, error: "Failed to check consistency" });
  }
};

/**
 * Validate unread count for specific conversation
 */
export const validateUnreadCount = async (req: Request | any, res: Response | any) => {
  try {
    const userId = (req as any).user.id;
    const { conversationId } = (req as any).params;

    // Verify access
    const hasAccess = await isUserParticipant(conversationId, userId);
    if (!hasAccess) {
      return res.status(403).json({ success: false, error: "Access denied to this conversation" });
    }

    const result = await UnreadValidationService.validateConversation(userId, conversationId);

    return res.json({
      success: true,
      data: result,
    });
  } catch (error: any) {
    logger.error("Error validating unread count:", error);
    return res.status(500).json({ success: false, error: "Failed to validate unread count" });
  }
};

/**
 * Validate all unread counts for user
 */
export const validateUserUnreadCounts = async (req: Request | any, res: Response | any) => {
  try {
    const userId = (req as any).user.id;

    const result = await UnreadValidationService.validateUserConversations(userId);

    return res.json({
      success: true,
      data: result,
    });
  } catch (error: any) {
    logger.error("Error validating user unread counts:", error);
    return res.status(500).json({ success: false, error: "Failed to validate unread counts" });
  }
};

/**
 * Fix unread count for conversation (admin endpoint)
 */
export const fixUnreadCount = async (req: Request | any, res: Response | any) => {
  try {
    const userId = (req as any).user.id;
    const { conversationId } = (req as any).params;

    // Verify access
    const hasAccess = await isUserParticipant(conversationId, userId);
    if (!hasAccess) {
      return res.status(403).json({ success: false, error: "Access denied to this conversation" });
    }

    const result = await UnreadValidationService.fixUnreadCount(userId, conversationId);

    logger.info("Fixed unread count", {
      userId,
      conversationId,
      corrected: result.corrected,
      previousCount: result.previousCount,
      newCount: result.newCount,
    });

    return res.json({
      success: true,
      data: result,
    });
  } catch (error: any) {
    logger.error("Error fixing unread count:", error);
    return res.status(500).json({ success: false, error: "Failed to fix unread count" });
  }
};

/**
 * Get messages by sequence range (Phase 4 - Sequence-based ordering)
 * Ensures consistent message ordering independent of network state
 */
export const getMessagesBySequence = async (req: Request | any, res: Response | any) => {
  try {
    const { conversationId } = (req as any).params;
    const userId = (req as any).user.id;
    const { fromSequence, limit, descending } = (req as any).query;

    // Verify access
    const hasAccess = await isUserParticipant(conversationId, userId);
    if (!hasAccess) {
      return res.status(403).json({ success: false, error: "Access denied to this conversation" });
    }

    const result = await SequenceService.getMessagesBySequence(conversationId, userId, {
      fromSequence: fromSequence ? Number(fromSequence) : 0,
      limit: limit ? Math.min(Number(limit), 100) : 25,
      descending: descending === "true",
    });

    return res.json({
      success: true,
      data: result,
    });
  } catch (error: any) {
    logger.error("Error getting messages by sequence:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch messages" });
  }
};

/**
 * Get next unread sequence for conversation
 */
export const getNextUnreadSequence = async (req: Request | any, res: Response | any) => {
  try {
    const { conversationId } = (req as any).params;
    const userId = (req as any).user.id;

    // Verify access
    const hasAccess = await isUserParticipant(conversationId, userId);
    if (!hasAccess) {
      return res.status(403).json({ success: false, error: "Access denied to this conversation" });
    }

    const nextSequence = await SequenceService.getNextUnreadSequence(conversationId, userId);

    return res.json({
      success: true,
      data: { nextUnreadSequence: nextSequence },
    });
  } catch (error: any) {
    logger.error("Error getting next unread sequence:", error);
    return res.status(500).json({ success: false, error: "Failed to get unread sequence" });
  }
};

/**
 * Validate sequence continuity (admin endpoint)
 */
export const validateSequenceContinuity = async (req: Request | any, res: Response | any) => {
  try {
    const { conversationId } = (req as any).params;
    const userId = (req as any).user.id;

    // Verify access
    const hasAccess = await isUserParticipant(conversationId, userId);
    if (!hasAccess) {
      return res.status(403).json({ success: false, error: "Access denied to this conversation" });
    }

    const result = await SequenceService.validateSequenceContinuity(conversationId);

    if (!result.isContinuous && result.gaps.length > 0) {
      logger.warn("Sequence continuity issue detected", {
        conversationId,
        gaps: result.gaps,
        details: result.details,
      });
    }

    return res.json({
      success: true,
      data: result,
    });
  } catch (error: any) {
    logger.error("Error validating sequence continuity:", error);
    return res.status(500).json({ success: false, error: "Failed to validate sequences" });
  }
};
