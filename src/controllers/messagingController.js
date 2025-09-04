import { Op } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import sequelize from "../config/sequelize.js";
import {
  Conversation,
  Message,
  ConversationParticipant,
  User,
} from "../models/index.js";
import logger from "../config/logger.js";
import {
  sanitizeMessageContent,
  sanitizeUserId,
  sanitizeConversationId,
  sanitizeMessageIds,
  sanitizePaginationParams,
} from "../utils/inputSanitization.js";

// Simple timing utilities for slow query logging
const SLOW_QUERY_MS = Number(process.env.MESSAGING_SLOW_MS ?? 300);
const nowNs = () => process.hrtime.bigint();
const msSince = (startNs) => Number((nowNs() - startNs) / 1000000n);

// Safely parse a JSON-like field that may be stored as an object, JSON string,
// or double-encoded JSON string (e.g., '"{\"key\":\"value\"}"').
function parseStatusField(raw) {
  try {
    if (raw == null) return {};
    if (typeof raw === "object") return raw;
    if (typeof raw === "string") {
      // First parse
      let parsed = JSON.parse(raw);
      // If it is still a string (double-encoded), parse again
      if (typeof parsed === "string") {
        try {
          parsed = JSON.parse(parsed);
        } catch {}
      }
      return typeof parsed === "object" && parsed !== null ? parsed : {};
    }
    return {};
  } catch (e) {
    logger.warn("Failed to parse status field, using empty object", {
      error: e?.message,
      sample: typeof raw === "string" ? raw.slice(0, 200) : typeof raw,
    });
    return {};
  }
}

// Check if a user participates in a conversation, supporting both modern and legacy schemas
async function isUserParticipant(conversationId, userId) {
  // 1) Modern schema: ConversationParticipant
  const participant = await ConversationParticipant.findOne({
    where: { conversation_id: conversationId, user_id: userId },
  });
  if (participant) return true;

  // 2) Legacy schema: conversations.participant1_id / participant2_id
  try {
    const conv = await Conversation.findByPk(conversationId, {
      attributes: ["id", "participant1_id", "participant2_id"],
      raw: true,
    });
    if (conv) {
      if (conv.participant1_id === userId || conv.participant2_id === userId) {
        return true;
      }
    }
  } catch (e) {
    // ignore, table may not have legacy columns
  }

  return false;
}

/**
 * Get all conversations for the authenticated user
 */
export const getConversations = async (req, res) => {
  try {
    const t0 = nowNs();
    const userId = req.user.id;

    // Pagination params: default limit 20, cap at 50
    const { limit: rawLimit } = sanitizePaginationParams(undefined, req.query.limit);
    const limit = Math.min(Math.max(rawLimit || 20, 1), 50);
    const cursor = req.query.cursor; // expect ISO timestamp for last_message_at

    // Step 1: Get conversation IDs the user participates in
    const participantRows = await ConversationParticipant.findAll({
      where: { user_id: userId },
      attributes: ["conversation_id"],
      raw: true,
    });
    const allConvIds = participantRows.map((p) => p.conversation_id);
    if (allConvIds.length === 0) {
      return res.json({ success: true, data: { conversations: [], nextCursor: null } });
    }

    // Step 2: Fetch conversations ordered by last_message_at DESC with cursor if provided
    const convWhere = { id: { [Op.in]: allConvIds } };
    if (cursor) {
      convWhere.last_message_at = { [Op.lt]: new Date(cursor) };
    }

    const conversations = await Conversation.findAll({
      attributes: ["id", "last_message_at", "updated_at"],
      where: convWhere,
      order: [["last_message_at", "DESC"]],
      limit: limit,
    });

    const conversationIds = conversations.map((c) => c.id);

    // Step 3: Fetch other participant users for these conversations
    const partRows = await ConversationParticipant.findAll({
      where: { conversation_id: { [Op.in]: conversationIds } },
      attributes: ["conversation_id", "user_id"],
      include: [
        { model: User, as: "user", attributes: ["id", "username", "name", "role"] },
      ],
    });

    const otherUserByConv = {};
    for (const row of partRows) {
      if (row.user_id !== userId) {
        otherUserByConv[row.conversation_id] = row.user;
      }
    }

    // Step 4: Fetch last message per conversation (descending newest first, then pick first per conv)
    const lastMsgs = await Message.findAll({
      where: { conversation_id: { [Op.in]: conversationIds } },
      include: [
        { model: User, as: "sender", attributes: ["id", "username", "name"] },
      ],
      order: [["conversation_id", "ASC"], ["created_at", "DESC"]],
    });
    const lastMsgByConv = {};
    for (const m of lastMsgs) {
      if (!lastMsgByConv[m.conversation_id]) {
        lastMsgByConv[m.conversation_id] = m;
      }
    }

    // Step 5: Unread counts via unread_counters if available; else fallback compute but for limited convIds only
    const unreadCountMap = {};
    let usedDenorm = false;
    try {
      const [rows] = await sequelize.query(
        `SELECT conversation_id, unread_count FROM unread_counters
         WHERE user_id = :userId AND conversation_id IN (:convIds)`,
        { replacements: { userId, convIds: conversationIds } }
      );
      if (Array.isArray(rows)) {
        usedDenorm = true;
        rows.forEach((r) => {
          unreadCountMap[r.conversation_id] = Number(r.unread_count) || 0;
        });
      }
    } catch {}

    if (!usedDenorm) {
      let unreadCounts;
      try {
        unreadCounts = await Message.findAll({
          attributes: [
            "conversation_id",
            [sequelize.fn("COUNT", sequelize.col("id")), "unread_count"],
          ],
          where: {
            conversation_id: { [Op.in]: conversationIds },
            recipient_id: userId,
            is_deleted: false,
            [Op.or]: [
              { opened_status: null },
              { opened_status: { [Op.notLike]: `%%%"${userId}":%` } },
            ],
          },
          group: ["conversation_id"],
          raw: true,
        });
      } catch {
        unreadCounts = await Message.findAll({
          attributes: [
            "conversation_id",
            [sequelize.fn("COUNT", sequelize.col("id")), "unread_count"],
          ],
          where: {
            conversation_id: { [Op.in]: conversationIds },
            recipient_id: userId,
            is_deleted: false,
            [Op.or]: [
              { read_status: null },
              { read_status: { [Op.notLike]: `%%%"${userId}":%` } },
            ],
          },
          group: ["conversation_id"],
          raw: true,
        });
      }
      unreadCounts.forEach((item) => {
        unreadCountMap[item.conversation_id] = parseInt(item.unread_count) || 0;
      });
    }

    // Step 6: Format response with projection
    const formattedConversations = conversations.map((c) => {
      const lm = lastMsgByConv[c.id];
      return {
        id: c.id,
        otherParticipant: otherUserByConv[c.id] || null,
        lastMessage: lm
          ? {
              id: lm.id,
              content: lm.content,
              timestamp: lm.timestamp || lm.created_at,
              sender: lm.sender,
            }
          : null,
        lastMessageAt: c.last_message_at,
        updatedAt: c.updated_at,
        unread_count: unreadCountMap[c.id] || 0,
      };
    });

    const nextCursor =
      formattedConversations.length > 0
        ? formattedConversations[formattedConversations.length - 1].lastMessageAt
        : null;

    const durationMs = msSince(t0);
    if (durationMs > SLOW_QUERY_MS) {
      logger.warn("[getConversations] slow response", {
        userId,
        durationMs,
        returned: formattedConversations.length,
        limit,
        hasCursor: !!cursor,
      });
    } else {
      logger.debug("[getConversations] timing", { durationMs, returned: formattedConversations.length });
    }
    res.json({ success: true, data: { conversations: formattedConversations, nextCursor } });
  } catch (error) {
    logger.error("Error fetching conversations:", error);
    res.status(500).json({
      success: false,
      error: "Failed to fetch conversations",
    });
  }
};

/**
 * Get messages for a specific conversation
 */
export const getMessages = async (req, res) => {
  try {
    const t0 = nowNs();
    const { conversationId } = req.params;
    const userId = req.user.id;
    const { page, limit } = sanitizePaginationParams(
      req.query.page,
      req.query.limit
    );
    const offset = (page - 1) * limit;
    const before = req.query.before; // ISO timestamp or date string

    // Verify user is participant in conversation (supports legacy schema)
    const participates = await isUserParticipant(conversationId, userId);
    if (!participates) {
      return res.status(403).json({
        success: false,
        error: "Access denied to this conversation",
      });
    }

    const whereClause = { conversation_id: conversationId };
    if (before) {
      // Fetch messages strictly before the given timestamp for cursor-based pagination
      whereClause.created_at = { [Op.lt]: new Date(before) };
    }

    const messages = await Message.findAndCountAll({
      where: whereClause,
      include: [
        {
          model: User,
          as: "sender",
          attributes: ["id", "username", "name", "role"],
        },
      ],
      // Latest first by default for chat threads
      order: [["created_at", "DESC"]],
      limit,
      offset,
    });

    const formattedMessages = messages.rows.map((message) => {
      // Determine perspective and whose status to check
      const isSender = message.sender_id === userId;
      const otherUserId = isSender ? message.recipient_id : message.sender_id;

      // For sender: check recipient's flags; for recipient: check their own
      const readCheckUserId = isSender ? otherUserId : userId;
      const openedCheckUserId = isSender ? otherUserId : userId;
      const deliveredCheckUserId = isSender ? otherUserId : userId;

      return {
        id: message.id,
        content: message.content,
        timestamp: message.timestamp || message.created_at,
        sender: message.sender,
        senderType: message.sender_type,
        isRead: !!message.read_status[readCheckUserId],
        readAt: message.read_status[readCheckUserId] || null,
        isOpened: !!message.opened_status[openedCheckUserId],
        openedAt: message.opened_status[openedCheckUserId] || null,
        isDelivered: !!message.delivered_status[deliveredCheckUserId],
        deliveredAt: message.delivered_status[deliveredCheckUserId] || null,
      };
    });

    const durationMs = msSince(t0);
    if (durationMs > SLOW_QUERY_MS) {
      logger.warn("[getMessages] slow response", {
        userId,
        conversationId,
        durationMs,
        returned: formattedMessages.length,
        limit,
        hasBefore: !!before,
      });
    } else {
      logger.debug("[getMessages] timing", { durationMs, returned: formattedMessages.length });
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
          // For cursor-based pagination on DESC order, expose nextBefore (oldest returned)
          nextBefore:
            formattedMessages.length > 0
              ? formattedMessages[formattedMessages.length - 1].timestamp
              : null,
        },
      },
    });
  } catch (error) {
    logger.error("Error fetching messages:", error);
    res.status(500).json({
      success: false,
      error: "Failed to fetch messages",
    });
  }
};

/**
 * Lightweight unread count for navbar badges
 * Returns total unread and per-conversation map for the authenticated user.
 */
export const getUnreadCount = async (req, res) => {
  try {
    const userId = req.user.id;

    // Try to read from denormalized unread_counters table if it exists
    let byConversation = {};
    let total = 0;
    try {
      const [rows] = await sequelize.query(
        `SELECT conversation_id, unread_count
         FROM unread_counters
         WHERE user_id = :userId`,
        { replacements: { userId } }
      );
      if (Array.isArray(rows) && rows.length > 0) {
        rows.forEach((r) => {
          const c = r.conversation_id;
          const n = Number(r.unread_count) || 0;
          byConversation[c] = n;
          total += n;
        });
        return res.json({ success: true, data: { total, byConversation } });
      }
    } catch (e) {
      // Table may not exist yet; fall through to compute on the fly
      logger.debug("unread_counters table not available, computing on the fly");
    }

    // Fallback: compute unread where opened_status does not include the user (or read_status)
    let unreadCounts;
    try {
      unreadCounts = await Message.findAll({
        attributes: [
          "conversation_id",
          [sequelize.fn("COUNT", sequelize.col("id")), "unread_count"],
        ],
        where: {
          recipient_id: userId,
          is_deleted: false,
          [Op.or]: [
            { opened_status: null },
            { opened_status: { [Op.notLike]: `%"${userId}":%` } },
          ],
        },
        group: ["conversation_id"],
        raw: true,
      });
    } catch (err) {
      // Fallback to read_status if opened_status not available
      unreadCounts = await Message.findAll({
        attributes: [
          "conversation_id",
          [sequelize.fn("COUNT", sequelize.col("id")), "unread_count"],
        ],
        where: {
          recipient_id: userId,
          is_deleted: false,
          [Op.or]: [
            { read_status: null },
            { read_status: { [Op.notLike]: `%"${userId}":%` } },
          ],
        },
        group: ["conversation_id"],
        raw: true,
      });
    }

    unreadCounts.forEach((item) => {
      const c = item.conversation_id;
      const n = parseInt(item.unread_count) || 0;
      byConversation[c] = n;
      total += n;
    });

    res.json({ success: true, data: { total, byConversation } });
  } catch (error) {
    logger.error("Error computing unread count:", error);
    res.status(500).json({
      success: false,
      error: "Failed to fetch unread count",
    });
  }
};

/**
 * Send a new message
 */
export const sendMessage = async (req, res) => {
  try {
    const {
      recipientId: rawRecipientId,
      content: rawContent,
      conversationId: rawConversationId,
    } = req.body;
    const senderId = req.user.id;

    // Sanitize/validate inputs
    let content, recipientId, conversationId;
    try {
      content = sanitizeMessageContent(rawContent);
      recipientId = rawRecipientId ? sanitizeUserId(rawRecipientId) : null;
      conversationId = rawConversationId
        ? sanitizeConversationId(rawConversationId)
        : null;
    } catch (e) {
      return res.status(400).json({ success: false, error: e.message });
    }

    if (!content || content.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: "Message content is required",
      });
    }

    if (!recipientId && !conversationId) {
      return res.status(400).json({
        success: false,
        error: "Either recipientId or conversationId is required",
      });
    }

    // Validate recipient existence when recipientId is provided
    let recipient = null;
    if (recipientId) {
      recipient = await User.findByPk(recipientId);
      if (!recipient) {
        return res.status(400).json({
          success: false,
          error: "Recipient not found",
        });
      }
      // Regular users can only message admin users
      if (
        req.user.role === "lainnya" &&
        !["super_admin", "co_admin"].includes(recipient.role)
      ) {
        return res.status(403).json({
          success: false,
          error: "You can only send messages to admin users",
        });
      }
    }

    let conversation;

    if (conversationId) {
      // Use existing conversation and verify participant
      conversation = await Conversation.findByPk(conversationId);
      if (!conversation) {
        return res.status(404).json({
          success: false,
          error: "Conversation not found",
        });
      }
      const isParticipant = await ConversationParticipant.findOne({
        where: { conversation_id: conversationId, user_id: senderId },
      });
      if (!isParticipant) {
        return res.status(403).json({
          success: false,
          error: "Access denied to this conversation",
        });
      }
    } else {
      // Find or create conversation
      const existingParticipants = await ConversationParticipant.findAll({
        where: {
          user_id: { [Op.in]: [senderId, recipientId] },
        },
        group: ["conversation_id"],
        having: sequelize.literal("COUNT(DISTINCT user_id) = 2"),
      });

      if (existingParticipants.length > 0) {
        conversation = await Conversation.findByPk(
          existingParticipants[0].conversation_id
        );
      } else {
        // Create new conversation (support legacy schema with participant1_id/participant2_id)
        const newId = uuidv4();
        try {
          // Try legacy schema first via raw SQL (model doesn't include legacy cols)
          await sequelize.query(
            `INSERT INTO conversations (id, participant1_id, participant2_id, created_at, updated_at)
             VALUES (:id, :p1, :p2, NOW(), NOW())`,
            { replacements: { id: newId, p1: senderId, p2: recipientId } }
          );
          conversation = await Conversation.findByPk(newId);
        } catch (e) {
          // Fallback to modern schema
          conversation = await Conversation.create({ id: newId });
        }

        // Add participants (modern schema). Wrap in try/catch in case table doesn't exist in legacy DB.
        try {
          const senderIsAdmin = ["super_admin", "co_admin"].includes(
            req.user.role
          );
          const recipientRole = recipient?.role || "user";
          await ConversationParticipant.bulkCreate([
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
              user_type: ["super_admin", "co_admin"].includes(recipientRole)
                ? "admin"
                : "user",
            },
          ]);
        } catch {}
      }
    }

    // Determine recipient_id
    let actualRecipientId = recipientId;
    if (!actualRecipientId && conversationId) {
      // For existing conversations, find the other participant
      const participants = await ConversationParticipant.findAll({
        where: { conversation_id: conversationId },
        attributes: ["user_id"],
      });
      actualRecipientId = participants.find(
        (p) => p.user_id !== senderId
      )?.user_id;
    }

    if (!actualRecipientId) {
      return res.status(400).json({
        success: false,
        error: "Could not determine recipient",
      });
    }

    // Create the message
    const message = await Message.create({
      id: uuidv4(),
      conversation_id: conversation.id,
      sender_id: senderId,
      recipient_id: actualRecipientId,
      sender_type: ["super_admin", "co_admin"].includes(req.user.role)
        ? "admin"
        : "user",
      content: content.trim(),
      // Store as object; model setter will stringify
      read_status: { [senderId]: new Date().toISOString() },
    });

    // Update conversation timestamp
    await conversation.update({
      last_message_at: message.created_at,
    });

    // Maintain denormalized unread counters
    try {
      // Ensure rows exist for both participants
      await sequelize.query(
        `INSERT INTO unread_counters (id, conversation_id, user_id, unread_count, updated_at)
         VALUES (:id1, :conv, :u1, 0, NOW())
         ON DUPLICATE KEY UPDATE updated_at = VALUES(updated_at)`,
        { replacements: { id1: uuidv4(), conv: conversation.id, u1: senderId } }
      );
      await sequelize.query(
        `INSERT INTO unread_counters (id, conversation_id, user_id, unread_count, updated_at)
         VALUES (:id2, :conv, :u2, 0, NOW())
         ON DUPLICATE KEY UPDATE updated_at = VALUES(updated_at)`,
        { replacements: { id2: uuidv4(), conv: conversation.id, u2: actualRecipientId } }
      );
      // Increment recipient's counter
      await sequelize.query(
        `UPDATE unread_counters
         SET unread_count = unread_count + 1, updated_at = NOW()
         WHERE conversation_id = :conv AND user_id = :recipient`,
        { replacements: { conv: conversation.id, recipient: actualRecipientId } }
      );
    } catch (e) {
      logger.debug("unread_counters table not updated on send (likely absent)", { error: e?.message });
    }

    // Load message with sender info
    const fullMessage = await Message.findByPk(message.id, {
      include: [
        {
          model: User,
          as: "sender",
          attributes: ["id", "username", "name", "role"],
        },
      ],
    });

    res.status(201).json({
      success: true,
      data: {
        message: {
          id: fullMessage.id,
          content: fullMessage.content,
          timestamp: fullMessage.created_at,
          sender: fullMessage.sender,
          senderType: fullMessage.sender_type,
          conversationId: conversation.id,
        },
        conversationId: conversation.id,
      },
    });
  } catch (error) {
    logger.error("Error sending message:", error);
    res.status(500).json({
      success: false,
      error:
        process.env.NODE_ENV === "production"
          ? "Failed to send message"
          : `Failed to send message: ${error.message}`,
    });
  }
};

/**
 * Mark messages as opened
 */
export const markAsOpened = async (req, res) => {
  try {
    const { conversationId: rawConversationId } = req.params;
    const { messageIds: rawMessageIds } = req.body;
    const userId = req.user.id;

    let conversationId, messageIds;
    try {
      conversationId = sanitizeConversationId(rawConversationId);
      messageIds = sanitizeMessageIds(rawMessageIds);
    } catch (e) {
      return res.status(400).json({ success: false, error: e.message });
    }

    logger.debug(`[markAsOpened] markAsOpened endpoint called`, {
      conversationId,
      messageIdsCount: Array.isArray(messageIds) ? messageIds.length : 0,
      userId,
    });

    if (!messageIds || !Array.isArray(messageIds)) {
      return res.status(400).json({
        success: false,
        error: "messageIds array is required",
      });
    }

    // Verify user is participant (supports legacy schema)
    const participates = await isUserParticipant(conversationId, userId);
    if (!participates) {
      return res.status(403).json({
        success: false,
        error: "Access denied to this conversation",
      });
    }

    // Update opened status for messages
    const messages = await Message.findAll({
      where: {
        id: { [Op.in]: messageIds },
        conversation_id: conversationId,
      },
    });

    let newlyOpenedCount = 0;
    for (const message of messages) {
      logger.debug(`Processing message ${message.id} for opened status update`);

      // Ensure opened_status is properly parsed as an object (handle double-encoding)
      const rawOpenedStatus = message.getDataValue("opened_status");
      logger.debug(`Raw opened_status type`, { type: typeof rawOpenedStatus });
      const openedStatus = parseStatusField(rawOpenedStatus);

      // Only count decrement if current user is the recipient and was previously not opened
      const wasOpened = !!openedStatus[userId];
      const isRecipient = message.recipient_id === userId;
      if (!wasOpened && isRecipient) {
        newlyOpenedCount += 1;
      }

      openedStatus[userId] = new Date().toISOString();
      logger.debug(`Updated opened_status for message`, {
        messageId: message.id,
      });
      await message.update({ opened_status: openedStatus });
    }

    // Decrement unread counter for this user if denorm table exists
    if (newlyOpenedCount > 0) {
      try {
        await sequelize.query(
          `UPDATE unread_counters
           SET unread_count = GREATEST(0, unread_count - :dec), updated_at = NOW()
           WHERE conversation_id = :convId AND user_id = :userId`,
          { replacements: { dec: newlyOpenedCount, convId: conversationId, userId } }
        );
      } catch (e) {
        logger.debug("unread_counters table not updated on markAsOpened (likely absent)", { error: e?.message });
      }
    }

    res.json({
      success: true,
      data: { updatedCount: messages.length },
    });
  } catch (error) {
    logger.error("Error marking messages as opened:", error);
    res.status(500).json({
      success: false,
      error: "Failed to mark messages as opened",
    });
  }
};

/**
 * Mark messages as read
 */
export const markAsRead = async (req, res) => {
  try {
    const { conversationId: rawConversationId } = req.params;
    const { messageIds: rawMessageIds } = req.body;
    const userId = req.user.id;

    let conversationId, messageIds;
    try {
      conversationId = sanitizeConversationId(rawConversationId);
      messageIds = sanitizeMessageIds(rawMessageIds);
    } catch (e) {
      return res.status(400).json({ success: false, error: e.message });
    }

    if (!messageIds || !Array.isArray(messageIds)) {
      return res.status(400).json({
        success: false,
        error: "messageIds array is required",
      });
    }

    // Verify user is participant (supports legacy schema)
    const participates = await isUserParticipant(conversationId, userId);
    if (!participates) {
      return res.status(403).json({
        success: false,
        error: "Access denied to this conversation",
      });
    }

    // Update read status for messages
    const messages = await Message.findAll({
      where: {
        id: { [Op.in]: messageIds },
        conversation_id: conversationId,
      },
    });

    let newlyReadCount = 0;
    for (const message of messages) {
      logger.debug(`Processing message ${message.id} for read status update`);

      // Ensure read_status is properly parsed as an object (handle double-encoding)
      const rawReadStatus = message.getDataValue("read_status");
      logger.debug(`Raw read_status type`, { type: typeof rawReadStatus });
      const readStatus = parseStatusField(rawReadStatus);

      const wasRead = !!readStatus[userId];
      const isRecipient = message.recipient_id === userId;
      if (!wasRead && isRecipient) {
        newlyReadCount += 1;
      }

      readStatus[userId] = new Date().toISOString();
      logger.debug(`Updated read_status for message`, {
        messageId: message.id,
      });
      await message.update({ read_status: readStatus });
    }

    // Decrement unread counter for this user if denorm table exists
    if (newlyReadCount > 0) {
      try {
        await sequelize.query(
          `UPDATE unread_counters
           SET unread_count = GREATEST(0, unread_count - :dec), updated_at = NOW()
           WHERE conversation_id = :convId AND user_id = :userId`,
          { replacements: { dec: newlyReadCount, convId: conversationId, userId } }
        );
      } catch (e) {
        logger.debug("unread_counters table not updated on markAsRead (likely absent)", { error: e?.message });
      }
    }

    res.json({
      success: true,
      data: { updatedCount: messages.length },
    });
  } catch (error) {
    logger.error("Error marking messages as read:", error);
    res.status(500).json({
      success: false,
      error: "Failed to mark messages as read",
    });
  }
};
