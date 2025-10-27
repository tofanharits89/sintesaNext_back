/**
 * ConversationController - Thin HTTP layer for conversation operations
 * Refactored from messaging.controller.ts following Phase 2 plan
 * Uses facade pattern to maintain API compatibility
 */

import { Request, Response } from "express";
import { ConversationParticipant, Conversation, User, Message } from "../../../models/index.js";
import logger from "../../../config/logger.js";
import {
  buildConversationDto,
  buildLastMessageFromRow,
} from "../../../utils/messagingShared.js";
import {
  recalculateUnreadCount,
  syncUnreadCount,
  initializeUnreadCounters,
  incrementUnreadCount,
} from "../../../utils/unreadCountManager.js";
import sequelize from "../../../config/sequelize.js";
import { Op } from "sequelize";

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
    const conv = await (ConversationParticipant as any).findByPk(conversationId, {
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
 * ConversationController - Thin HTTP handlers only
 */
export class ConversationController {
  /**
   * Get all conversations for authenticated user
   */
  static async getConversations(req: Request | any, res: Response | any): Promise<void> {
    try {
      const t0 = nowNs();
      const userId = (req as any).user.id;
      const { limit: rawLimit } = req.query || {};
      const limit = Math.min(Math.max(Number(rawLimit) || 20, 1), 50);
      const cursor = req.query?.cursor as string | undefined;

      // Step 1: Get conversation IDs user participates in
      const participantRows = await (ConversationParticipant as any).findAll({
        where: { user_id: userId },
        attributes: ["conversation_id"],
        raw: true,
      });
      const allConvIds: any[] = participantRows.map((p: any) => p.conversation_id);
      if (allConvIds.length === 0) {
        res.json({ success: true, data: { conversations: [], nextCursor: null } });
        return;
      }

      // Step 2: Fetch conversations ordered by last_message_at DESC with cursor if provided
      const convWhere: any = { id: { [Op.in]: allConvIds } };
      if (cursor) convWhere.last_message_at = { [Op.lt]: new Date(cursor) };

      const conversations = await (Conversation as any).findAll({
        attributes: ["id", "last_message_at", "updated_at"],
        where: convWhere,
        order: [["last_message_at", "DESC"]],
        limit,
      });

      const conversationIds: any[] = conversations.map((c: any) => c.id);
      if (conversationIds.length === 0) {
        res.json({ success: true, data: { conversations: [], nextCursor: null } });
        return;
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
            required: false, // Allow participants even if user data is missing
          },
        ],
      });
      const otherUserByConv: Record<string, any> = {};
      for (const row of partRows) {
        if ((row as any).user_id !== userId) {
          const userData = (row as any).user;
          // Create fallback user data if user association is null
          if (userData) {
            otherUserByConv[(row as any).conversation_id] = userData;
          } else {
            // Fallback: create minimal user object to prevent "Unknown User"
            otherUserByConv[(row as any).conversation_id] = {
              id: (row as any).user_id,
              username: `User_${(row as any).user_id?.slice(0, 8) || 'Unknown'}`,
              name: "Unknown User",
              role: "lainnya"
            };
            (logger as any).warn('[getConversations] Missing user association for participant', {
              conversationId: (row as any).conversation_id,
              userId: (row as any).user_id
            });
          }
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

      res.json({ success: true, data: { conversations: formattedConversations, nextCursor } });
    } catch (error: any) {
      (logger as any).error("Error fetching conversations:", error);
      res.status(500).json({ success: false, error: "Failed to fetch conversations" });
    }
  }

  /**
   * Lightweight unread count for navbar badges
   */
  static async getUnreadCount(req: Request | any, res: Response | any): Promise<void> {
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
            res.json({ success: true, data: { total, byConversation } });
            return;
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

      res.json({ success: true, data: { total, byConversation } });
    } catch (error: any) {
      (logger as any).error("Error computing unread count:", error);
      res.status(500).json({ success: false, error: "Failed to fetch unread count" });
    }
  }
}

export default ConversationController;