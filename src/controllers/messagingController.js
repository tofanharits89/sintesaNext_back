import { Op } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import sequelize from "../config/sequelize.js";
import { Conversation, Message, ConversationParticipant, User } from "../models/index.js";
import logger from "../config/logger.js";
import {
  sanitizeMessageContent,
  sanitizeUserId,
  sanitizeConversationId,
  sanitizeMessageIds,
  sanitizePaginationParams,
} from "../utils/inputSanitization.js";
import {
  parseStatusField,
  buildConversationDto,
  isAdmin,
  canMessageRole,
  buildLastMessageFromRow,
} from "../utils/messagingShared.js";
import { rateLimiter } from "../services/rateLimitService.js";
import {
  incrementUnreadCount,
  decrementUnreadCount,
  resetUnreadCount,
  initializeUnreadCounters,
  syncUnreadCount,
  recalculateUnreadCount,
} from "../utils/unreadCountManager.js";
import crypto from "crypto";

// Simple timing utilities for slow query logging
const SLOW_QUERY_MS = Number(process.env.MESSAGING_SLOW_MS ?? 300);
const nowNs = () => process.hrtime.bigint();
const msSince = (startNs) => Number((nowNs() - startNs) / 1000000n);

// Helper function to generate message hash for deduplication
const generateMessageHash = (content, senderId, clientTimestamp) => {
  const data = `${content}:${senderId}:${clientTimestamp || Date.now()}`;
  return crypto.createHash('sha256').update(data).digest('hex').substring(0, 32);
};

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
      return res.json({
        success: true,
        data: { conversations: [], nextCursor: null },
      });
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
    // Guard: if no conversations in this page, avoid IN () in subsequent queries
    if (conversationIds.length === 0) {
      return res.json({
        success: true,
        data: { conversations: [], nextCursor: null },
      });
    }

    // Step 3: Fetch other participant users for these conversations
    const partRows = await ConversationParticipant.findAll({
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

    const otherUserByConv = {};
    for (const row of partRows) {
      if (row.user_id !== userId) {
        otherUserByConv[row.conversation_id] = row.user;
      }
    }

    // Step 4: Fetch last message via last_message_id join (fast path)
    console.log('🔍 [DEBUG] Fetching last messages for conversations:', conversationIds);
    const [rowsLast] = await sequelize.query(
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
    console.log('🔍 [DEBUG] Raw last message query results:', JSON.stringify(rowsLast, null, 2));
    const lastMsgByConv = {};
    for (const r of rowsLast) {
      const lastMsg = buildLastMessageFromRow(r);
      console.log(`🔍 [DEBUG] Conversation ${r.conv_id}: last_message_id=${r.conv_last_msg_id}, built lastMessage:`, lastMsg);
      lastMsgByConv[r.conv_id] = lastMsg;
    }

    // Step 5: Enhanced unread counts with proper JSON handling and consistency checks
    const unreadCountMap = {};
    let usedDenorm = false;
    
    // Try denormalized unread_counters table first
    try {
      const [rows] = await sequelize.query(
        `SELECT conversation_id, unread_count FROM unread_counters
         WHERE user_id = :userId AND conversation_id IN (:convIds)`,
        { replacements: { userId, convIds: conversationIds } },
      );
      if (Array.isArray(rows) && rows.length > 0) {
        usedDenorm = true;
        rows.forEach((r) => {
          unreadCountMap[r.conversation_id] = Math.max(0, Number(r.unread_count) || 0);
        });
      }
    } catch (e) {
      logger.debug("unread_counters table not available, falling back to computed counts");
    }

    // Fallback: compute unread using is_read boolean field
    if (!usedDenorm && conversationIds.length > 0) {
      try {
        // Use direct SQL query with is_read boolean field
        const [unreadRows] = await sequelize.query(
          `SELECT conversation_id, COUNT(*) as unread_count
           FROM messages 
           WHERE conversation_id IN (:convIds) 
             AND recipient_id = :userId 
             AND is_read = 0 
             AND is_deleted = 0
           GROUP BY conversation_id`,
          {
            replacements: { convIds: conversationIds, userId },
            type: sequelize.QueryTypes.SELECT
          }
        );

        unreadRows.forEach((item) => {
          const c = item.conversation_id;
          const n = Math.max(0, parseInt(item.unread_count) || 0);
          unreadCountMap[c] = n;
        });

        // Ensure all conversations have a count (default to 0)
        conversationIds.forEach(convId => {
          if (!(convId in unreadCountMap)) {
            unreadCountMap[convId] = 0;
          }
        });
      } catch (error) {
        logger.warn("Failed to compute unread counts using is_read field", { error: error.message });
        // Set all to 0 as fallback
        conversationIds.forEach(convId => {
          unreadCountMap[convId] = 0;
        });
      }
    }

    // Fallback to computed counts with improved JSON handling
    if (!usedDenorm) {
      let unreadCounts;
      try {
        // Use read_status for unread count calculation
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
              { read_status: {} },
              sequelize.literal(`JSON_EXTRACT(read_status, '$."{userId}"') IS NULL`)
            ]
          },
          group: ["conversation_id"],
          raw: true,
        });
      } catch (readError) {
        logger.warn("read_status query failed", { readError });
        unreadCounts = [];
      }
      
      unreadCounts.forEach((item) => {
        unreadCountMap[item.conversation_id] = Math.max(0, parseInt(item.unread_count) || 0);
      });
    }

    // Ensure all conversations have an unread count (default to 0)
    conversationIds.forEach(convId => {
      if (!(convId in unreadCountMap)) {
        unreadCountMap[convId] = 0;
      }
    });

    // Step 6: Format response with proper ordering and projection
    const formattedConversations = conversations.map((c) => {
      const lm = lastMsgByConv[c.id] || null;
      console.log(`🔍 [DEBUG] Formatting conversation ${c.id}: lastMessage=${JSON.stringify(lm)}, lastMessageAt=${c.last_message_at}`);
      const dto = buildConversationDto({
        conversationId: c.id,
        otherParticipant: otherUserByConv[c.id] || null,
        lastMessage: lm,
        lastMessageAt: c.last_message_at,
        updatedAt: c.updated_at,
        unreadCount: unreadCountMap[c.id] || 0,
      });
      console.log(`🔍 [DEBUG] Final DTO for conversation ${c.id}:`, JSON.stringify(dto, null, 2));
      return dto;
    });

    // Ensure conversations are properly sorted by lastMessageAt (most recent first)
    formattedConversations.sort((a, b) => {
      const aTime = new Date(a.lastMessageAt || a.updatedAt || 0).getTime();
      const bTime = new Date(b.lastMessageAt || b.updatedAt || 0).getTime();
      return bTime - aTime; // Descending order (newest first)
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
      logger.debug("[getConversations] timing", {
        durationMs,
        returned: formattedConversations.length,
      });
    }
    res.json({
      success: true,
      data: { conversations: formattedConversations, nextCursor },
    });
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
    const { page, limit } = sanitizePaginationParams(req.query.page, req.query.limit);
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
      const deliveredCheckUserId = isSender ? otherUserId : userId;

      return {
        id: message.id,
        content: message.content,
        timestamp: message.timestamp || message.created_at,
        sender: message.sender,
        senderType: message.sender_type,
        isRead: !!message.read_status[readCheckUserId],
        readAt: message.read_status[readCheckUserId] || null,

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
      logger.debug("[getMessages] timing", {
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
    const t0 = nowNs();
    const userId = req.user.id;

    // Get user's accessible conversations first to limit scope
    const participantRows = await ConversationParticipant.findAll({
      where: { user_id: userId },
      attributes: ["conversation_id"],
      raw: true,
    });
    const accessibleConvIds = participantRows.map((p) => p.conversation_id);

    let byConversation = {};
    let total = 0;
    let usedDenorm = false;

    // Try to read from denormalized unread_counters table if it exists
    if (accessibleConvIds.length > 0) {
      try {
        const [rows] = await sequelize.query(
          `SELECT conversation_id, unread_count
           FROM unread_counters
           WHERE user_id = :userId AND conversation_id IN (:convIds)`,
          { replacements: { userId, convIds: accessibleConvIds } },
        );
        if (Array.isArray(rows) && rows.length > 0) {
          usedDenorm = true;
          let needsSync = false;
          const denormCounts = {};
          
          rows.forEach((r) => {
            const c = r.conversation_id;
            const n = Math.max(0, Number(r.unread_count) || 0);
            denormCounts[c] = n;
            byConversation[c] = n;
            total += n;
          });
          
          // Ensure all accessible conversations have a count (default to 0)
          accessibleConvIds.forEach(convId => {
            if (!(convId in byConversation)) {
              byConversation[convId] = 0;
            }
          });

          // Periodically verify denormalized data consistency (every 10th request)
          if (Math.random() < 0.1) {
            logger.debug("[getUnreadCount] Running consistency check", { userId });
            
            // Sample check: verify a few conversations
            const sampleConvIds = accessibleConvIds.slice(0, Math.min(3, accessibleConvIds.length));
            for (const convId of sampleConvIds) {
              try {
                const actualCount = await recalculateUnreadCount(convId, userId);
                const denormCount = denormCounts[convId] || 0;
                
                if (actualCount !== denormCount) {
                  logger.warn("[getUnreadCount] Stale data detected, syncing", {
                    userId,
                    conversationId: convId,
                    denormCount,
                    actualCount
                  });
                  
                  // Sync this conversation
                  await syncUnreadCount(convId, userId);
                  byConversation[convId] = actualCount;
                  total = total - denormCount + actualCount;
                  needsSync = true;
                }
              } catch (syncError) {
                logger.error("[getUnreadCount] Sync error", { userId, convId, error: syncError.message });
              }
            }
            
            if (needsSync) {
              logger.info("[getUnreadCount] Corrected stale unread counts", { userId, total });
            }
          }

          const durationMs = msSince(t0);
          if (durationMs > SLOW_QUERY_MS) {
            logger.warn("[getUnreadCount] slow response (denorm)", { userId, durationMs, total });
          }
          return res.json({ success: true, data: { total, byConversation } });
        }
      } catch (e) {
        logger.debug("unread_counters table not available, computing on the fly", { error: e.message });
      }
    }

    // Fallback: compute unread with improved JSON handling
    if (!usedDenorm && accessibleConvIds.length > 0) {
      let unreadCounts;
      try {
        // Try opened_status first (preferred method)
        unreadCounts = await Message.findAll({
          attributes: [
            "conversation_id",
            [sequelize.fn("COUNT", sequelize.col("id")), "unread_count"],
          ],
          where: {
            conversation_id: { [Op.in]: accessibleConvIds },
            recipient_id: userId,
            is_deleted: false,
            [Op.or]: [
              { opened_status: null },
              { opened_status: {} },
              sequelize.literal(`JSON_EXTRACT(opened_status, '$."${userId}"') IS NULL`)
            ]
          },
          group: ["conversation_id"],
          raw: true,
        });
      } catch (openedError) {
        logger.debug("opened_status not available, falling back to read_status");
        try {
          // Fallback to read_status
          unreadCounts = await Message.findAll({
            attributes: [
              "conversation_id",
              [sequelize.fn("COUNT", sequelize.col("id")), "unread_count"],
            ],
            where: {
              conversation_id: { [Op.in]: accessibleConvIds },
              recipient_id: userId,
              is_deleted: false,
              [Op.or]: [
                { read_status: null },
                { read_status: {} },
                sequelize.literal(`JSON_EXTRACT(read_status, '$."${userId}"') IS NULL`)
              ]
            },
            group: ["conversation_id"],
            raw: true,
          });
        } catch (readError) {
          logger.warn("Both opened_status and read_status queries failed", { openedError, readError });
          unreadCounts = [];
        }
      }

      unreadCounts.forEach((item) => {
        const c = item.conversation_id;
        const n = Math.max(0, parseInt(item.unread_count) || 0);
        byConversation[c] = n;
        total += n;
      });

      // Ensure all accessible conversations have a count (default to 0)
      accessibleConvIds.forEach(convId => {
        if (!(convId in byConversation)) {
          byConversation[convId] = 0;
        }
      });
    }

    const durationMs = msSince(t0);
    if (durationMs > SLOW_QUERY_MS) {
      logger.warn("[getUnreadCount] slow response (computed)", { userId, durationMs, total });
    }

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
 * Admin endpoint to check unread count consistency
 * Compares denormalized unread_counters with actual message counts
 */
export const checkUnreadConsistency = async (req, res) => {
  try {
    const userId = req.user.id;
    const { conversationId } = req.query;

    // Get user's accessible conversations
    const participantRows = await ConversationParticipant.findAll({
      where: { user_id: userId },
      attributes: ["conversation_id"],
      raw: true,
    });
    const accessibleConvIds = participantRows.map((p) => p.conversation_id);

    // Filter by specific conversation if provided
    const targetConvIds = conversationId 
      ? accessibleConvIds.filter(id => id === conversationId)
      : accessibleConvIds.slice(0, 10); // Limit to 10 for performance

    const results = [];
    let totalInconsistencies = 0;

    for (const convId of targetConvIds) {
      try {
        // Get denormalized count
        const [denormRows] = await sequelize.query(
          `SELECT unread_count FROM unread_counters 
           WHERE conversation_id = :convId AND user_id = :userId`,
          { replacements: { convId, userId } }
        );
        const denormCount = denormRows.length > 0 ? Number(denormRows[0].unread_count) || 0 : 0;

        // Get actual count
        const actualCount = await recalculateUnreadCount(convId, userId);

        const isConsistent = denormCount === actualCount;
        if (!isConsistent) {
          totalInconsistencies++;
        }

        results.push({
          conversationId: convId,
          denormalizedCount: denormCount,
          actualCount,
          isConsistent,
          difference: actualCount - denormCount
        });

        // Auto-sync if inconsistent
        if (!isConsistent) {
          await syncUnreadCount(convId, userId);
          logger.warn("[checkUnreadConsistency] Auto-synced inconsistent count", {
            userId,
            conversationId: convId,
            denormCount,
            actualCount
          });
        }
      } catch (error) {
        results.push({
          conversationId: convId,
          error: error.message
        });
      }
    }

    res.json({
      success: true,
      data: {
        userId,
        totalConversationsChecked: targetConvIds.length,
        totalInconsistencies,
        results
      }
    });
  } catch (error) {
    logger.error("Error checking unread consistency:", error);
    res.status(500).json({
      success: false,
      error: "Failed to check consistency"
    });
  }
};

/**
 * Send a new message with enhanced validation and ordering
 */
export const sendMessage = async (req, res) => {
  try {
    const {
      recipientId: rawRecipientId,
      content: rawContent,
      conversationId: rawConversationId,
      clientTimestamp,
      messageHash,
      tempId
    } = req.body;
    const senderId = req.user.id;
    const clientIp = req.ip || req.connection.remoteAddress;

    // Check if user is blocked
    const blockStatus = await rateLimiter.isBlocked(senderId);
    if (blockStatus.blocked) {
      return res.status(429).json({
        success: false,
        error: "You are temporarily blocked from sending messages",
        blockReason: blockStatus.reason,
        expiresAt: blockStatus.expiresAt,
        expiresIn: blockStatus.expiresIn
      });
    }

    // Check rate limits
    const rateLimit = await rateLimiter.checkMessageRateLimit(senderId);
    if (!rateLimit.allowed) {
      return res.status(429).json({
        success: false,
        error: "Rate limit exceeded",
        resetTime: rateLimit.resetTime,
        current: rateLimit.current,
        limit: rateLimit.limit
      });
    }

    // Sanitize/validate inputs
    let content, recipientId, conversationId;
    try {
      content = sanitizeMessageContent(rawContent);
      recipientId = rawRecipientId ? sanitizeUserId(rawRecipientId) : null;
      conversationId = rawConversationId ? sanitizeConversationId(rawConversationId) : null;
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

    // Check for spam
    const spamCheck = await rateLimiter.checkSpam(senderId, content);
    if (spamCheck.isSpam) {
      return res.status(400).json({
        success: false,
        error: "Message flagged as spam",
        reason: spamCheck.reason,
        details: spamCheck
      });
    }

    // Generate message hash if not provided
    const finalMessageHash = messageHash || generateMessageHash(content, senderId, clientTimestamp);
    
    // Check for duplicate message
    if (finalMessageHash) {
      const existingMessage = await Message.findOne({ 
        where: { message_hash: finalMessageHash } 
      });
      if (existingMessage) {
        // Return existing message instead of creating duplicate
        const fullMessage = await Message.findByPk(existingMessage.id, {
          include: [
            {
              model: User,
              as: "sender",
              attributes: ["id", "username", "name", "role"],
            },
          ],
        });

        return res.status(200).json({
          success: true,
          data: {
            message: {
              id: fullMessage.id,
              content: fullMessage.content,
              timestamp: fullMessage.created_at,
              sender: fullMessage.sender,
              senderType: fullMessage.sender_type,
              conversationId: fullMessage.conversation_id,
              tempId: tempId // Echo back temp ID for reconciliation
            },
            conversationId: fullMessage.conversation_id,
            isDuplicate: true
          },
        });
      }
    }

    // Validate recipient existence and roles policy
    let recipient = null;
    if (recipientId) {
      recipient = await User.findByPk(recipientId);
      if (!recipient) {
        return res.status(400).json({
          success: false,
          error: "Recipient not found",
        });
      }
      // Policy: non-admins can only message admins
      if (!canMessageRole(req.user.role, recipient.role)) {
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
        conversation = await Conversation.findByPk(existingParticipants[0].conversation_id);
      } else {
        // Create new conversation (support legacy schema with participant1_id/participant2_id)
        const newId = uuidv4();
        try {
          // Try legacy schema first via raw SQL (model doesn't include legacy cols)
          await sequelize.query(
            `INSERT INTO conversations (id, participant1_id, participant2_id, created_at, updated_at)
             VALUES (:id, :p1, :p2, NOW(), NOW())`,
            { replacements: { id: newId, p1: senderId, p2: recipientId } },
          );
          conversation = await Conversation.findByPk(newId);
        } catch (e) {
          // Fallback to modern schema
          conversation = await Conversation.create({ id: newId });
        }

        // Add participants (modern schema). Wrap in try/catch in case table doesn't exist in legacy DB.
        try {
          const senderIsAdmin = ["super_admin", "co_admin"].includes(req.user.role);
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
              user_type: ["super_admin", "co_admin"].includes(recipientRole) ? "admin" : "user",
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
      actualRecipientId = participants.find((p) => p.user_id !== senderId)?.user_id;
    }

    if (!actualRecipientId) {
      return res.status(400).json({
        success: false,
        error: "Could not determine recipient",
      });
    }

    // Create the message with atomic sequence generation
    const message = await sequelize.transaction(async (t) => {
      // Get next sequence number atomically
      const [results] = await sequelize.query(
        `SELECT COALESCE(MAX(sequence), 0) + 1 as next_sequence 
         FROM messages 
         WHERE conversation_id = :conversationId`,
        { 
          replacements: { conversationId: conversation.id }, 
          transaction: t,
          type: sequelize.QueryTypes.SELECT 
        }
      );
      
      const sequence = results.next_sequence;
      
      // Create message with sequence
      return await Message.create({
        id: uuidv4(),
        conversation_id: conversation.id,
        sender_id: senderId,
        recipient_id: actualRecipientId,
        sender_type: isAdmin(req.user.role) ? "admin" : "user",
        content: content.trim(),
        sequence,
        message_hash: finalMessageHash,
        client_timestamp: clientTimestamp ? new Date(clientTimestamp) : null,
        // Store as object; model setter will stringify
        read_status: { [senderId]: new Date().toISOString() },
      }, { transaction: t });
    });

    // Update conversation denorm fields for fast listing
    // Ensure both last_message_at and last_message_id are set so the conversations endpoint
    // can reliably join and return lastMessage content. Also bump updated_at for visibility.
    await conversation.update({
      last_message_at: message.created_at,
      last_message_id: message.id,
      updated_at: new Date(),
    });

    // Maintain denormalized unread counters using the centralized manager
    try {
      // Initialize counters for both participants if needed
      await initializeUnreadCounters(conversation.id, senderId, actualRecipientId);
      
      // Increment recipient's counter
      await incrementUnreadCount(conversation.id, actualRecipientId, 1);
      
      // Periodic sync check (5% chance) to ensure consistency
      if (Math.random() < 0.05) {
        const actualCount = await recalculateUnreadCount(conversation.id, actualRecipientId);
        const [denormRows] = await sequelize.query(
          `SELECT unread_count FROM unread_counters 
           WHERE conversation_id = :convId AND user_id = :userId`,
          { replacements: { convId: conversation.id, userId: actualRecipientId } }
        );
        const denormCount = denormRows.length > 0 ? Number(denormRows[0].unread_count) || 0 : 0;
        
        if (Math.abs(actualCount - denormCount) > 1) { // Allow 1 message tolerance due to timing
          await syncUnreadCount(conversation.id, actualRecipientId);
          logger.warn("[sendMessage] Periodic sync detected inconsistency", {
            conversationId: conversation.id,
            userId: actualRecipientId,
            denormCount,
            actualCount
          });
        }
      }
    } catch (e) {
      logger.debug("unread_counters table not updated on send (likely absent)", {
        error: e?.message,
      });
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
          sequence: fullMessage.sequence,
          tempId: tempId // Echo back temp ID for reconciliation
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

    // Track which messages actually changed from unread -> read to notify via socket
    const idsToNotify = [];

    let newlyReadCount = 0;
    for (const message of messages) {
      logger.debug(`Processing message ${message.id} for read status update`);

      // Ensure read_status is properly parsed as an object (handle double-encoding)
      const readStatus = parseStatusField(message.read_status);

      const wasRead = !!readStatus[userId];
      const isRecipient = message.recipient_id === userId;
      if (!wasRead && isRecipient) {
        newlyReadCount += 1;
      }

      // Record for socket notification if this is a new read transition
      if (!wasRead) {
        idsToNotify.push(message.id);
      }

      readStatus[userId] = new Date().toISOString();
      logger.debug(`Updated read_status for message`, {
        messageId: message.id,
      });
      await message.update({ read_status: readStatus });
    }

    // Decrement unread counter for this user using the centralized manager
    // Changed: Now decrementing on READ to implement 2-state system (delivered -> read)
    if (newlyReadCount > 0) {
      await decrementUnreadCount(conversationId, userId, newlyReadCount);
      
      // Periodic sync check (10% chance) to ensure consistency after decrement
      if (Math.random() < 0.10) {
        try {
          const actualCount = await recalculateUnreadCount(conversationId, userId);
          const [denormRows] = await sequelize.query(
            `SELECT unread_count FROM unread_counters 
             WHERE conversation_id = :convId AND user_id = :userId`,
            { replacements: { convId: conversationId, userId } }
          );
          const denormCount = denormRows.length > 0 ? Number(denormRows[0].unread_count) || 0 : 0;
          
          if (actualCount !== denormCount) {
            await syncUnreadCount(conversationId, userId);
            logger.warn("[markAsRead] Periodic sync detected inconsistency", {
              conversationId,
              userId,
              denormCount,
              actualCount,
              newlyReadCount
            });
          }
        } catch (syncError) {
          logger.error("[markAsRead] Periodic sync failed", {
            conversationId,
            userId,
            error: syncError.message
          });
        }
      }
    }

    // Broadcast read status to other participants (real-time blue double checkmark)
    try {
      const io = req.app.get("io");
      if (io && Array.isArray(idsToNotify) && idsToNotify.length > 0) {
        io.to(`conversation:${conversationId}`).emit("message:read", {
          userId,
          messageIds: idsToNotify,
          conversationId,
          readAt: new Date().toISOString(),
        });
      }
    } catch (e) {
      try {
        logger.warn("[markAsRead] Failed to emit message:read", { error: e?.message });
      } catch {}
    }

    res.json({
      success: true,
      data: { 
        updatedCount: messages.length,
        newlyReadCount,
        messageIds: idsToNotify
      },
    });
  } catch (error) {
    logger.error("Error marking messages as read:", error);
    res.status(500).json({
      success: false,
      error: "Failed to mark messages as read",
    });
  }
};
