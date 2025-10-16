import { Op } from "sequelize";
import sequelize from "../config/sequelize.js";
import { Message, ConversationParticipant } from "../models/index.js";
import logger from "../config/logger.js";
import {
  recalculateUnreadCount,
  syncUnreadCount,
  incrementUnreadCount,
  decrementUnreadCount,
} from "../utils/unreadCountManager.js";

/**
 * Unread Count Service - Handles all unread count calculations
 * Extracted from the over-complex messaging controller
 */

export interface UnreadCountResult {
  total: number;
  byConversation: Record<string, number>;
}

export interface UnreadCountMap {
  [conversationId: string]: number;
}

export class UnreadCountService {
  private static readonly CONSISTENCY_CHECK_SAMPLE_RATE = 0.1; // 10% sample rate
  private static readonly SYNC_CHECK_SAMPLE_RATE = 0.05; // 5% sample rate
  private static readonly MAX_SAMPLE_SIZE = 3; // Maximum conversations to sample

  /**
   * Get all unread counts for a user across all conversations
   * Uses denormalized table with fallback to computed counts
   */
  static async getUserUnreadCounts(userId: string): Promise<UnreadCountResult> {
    try {
      const accessibleConvIds = await this.getUserAccessibleConversations(userId);
      if (accessibleConvIds.length === 0) {
        return { total: 0, byConversation: {} };
      }

      // Try denormalized counters first
      const denormResult = await this.getDenormalizedCounts(userId, accessibleConvIds);
      if (denormResult.used) {
        await this.performConsistencyCheck(
          userId,
          accessibleConvIds,
          denormResult.result.byConversation,
        );
        return denormResult.result;
      }

      // Fallback to computed counts
      return await this.getComputedCounts(userId, accessibleConvIds);
    } catch (error) {
      logger.error("Error in getUserUnreadCounts:", error);
      return { total: 0, byConversation: {} };
    }
  }

  /**
   * Get unread counts for specific conversations
   */
  static async getConversationUnreadCounts(
    userId: string,
    conversationIds: string[],
  ): Promise<UnreadCountMap> {
    if (conversationIds.length === 0) {
      return {};
    }

    try {
      // Try denormalized counters first
      const denormCounts = await this.tryDenormalizedCounts(userId, conversationIds);
      if (denormCounts) {
        // Ensure all conversations have counts
        conversationIds.forEach((convId) => {
          if (!(convId in denormCounts)) {
            denormCounts[convId] = 0;
          }
        });
        return denormCounts;
      }

      // Fallback to computed counts
      return await this.computeUnreadCounts(userId, conversationIds);
    } catch (error) {
      logger.error("Error in getConversationUnreadCounts:", error);
      // Return empty counts on error
      const result: UnreadCountMap = {};
      conversationIds.forEach((convId) => {
        result[convId] = 0;
      });
      return result;
    }
  }

  /**
   * Increment unread count for a conversation
   */
  static async incrementUnreadCount(
    conversationId: string,
    userId: string,
    amount: number = 1,
  ): Promise<void> {
    try {
      await incrementUnreadCount(conversationId, userId, amount);
    } catch (error) {
      logger.warn("Failed to increment unread count:", {
        conversationId,
        userId,
        amount,
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  /**
   * Decrement unread count for a conversation
   */
  static async decrementUnreadCount(
    conversationId: string,
    userId: string,
    amount: number = 1,
  ): Promise<void> {
    try {
      await decrementUnreadCount(conversationId, userId, amount);
    } catch (error) {
      logger.warn("Failed to decrement unread count:", {
        conversationId,
        userId,
        amount,
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  /**
   * Check consistency of unread counts (admin endpoint)
   */
  static async checkConsistency(userId: string, conversationId?: string): Promise<any> {
    try {
      const accessibleConvIds = await this.getUserAccessibleConversations(userId);
      const targetConvIds = conversationId
        ? accessibleConvIds.filter((id) => id === conversationId)
        : accessibleConvIds.slice(0, 10); // Sample first 10

      const results = [];
      let totalInconsistencies = 0;

      for (const convId of targetConvIds) {
        try {
          const denormCount = await this.getDenormalizedCount(convId, userId);
          const actualCount = await recalculateUnreadCount(convId, userId);

          const isConsistent = denormCount === actualCount;
          if (!isConsistent) {
            totalInconsistencies++;
            await syncUnreadCount(convId, userId);
          }

          results.push({
            conversationId: convId,
            denormalizedCount: denormCount,
            actualCount,
            isConsistent,
            difference: actualCount - denormCount,
          });
        } catch (error) {
          results.push({
            conversationId: convId,
            error: error instanceof Error ? error.message : "Unknown error",
          });
        }
      }

      return {
        userId,
        totalConversationsChecked: targetConvIds.length,
        totalInconsistencies,
        results,
      };
    } catch (error) {
      logger.error("Error in checkConsistency:", error);
      throw new Error("Failed to check unread count consistency");
    }
  }

  /**
   * Get conversation IDs that user has access to
   */
  private static async getUserAccessibleConversations(userId: string): Promise<string[]> {
    const participantRows = await ConversationParticipant.findAll({
      where: { user_id: userId },
      attributes: ["conversation_id"],
      raw: true,
    });
    return participantRows.map((p: any) => p.conversation_id);
  }

  /**
   * Try to get counts from denormalized table
   */
  private static async tryDenormalizedCounts(
    userId: string,
    conversationIds: string[],
  ): Promise<UnreadCountMap | null> {
    try {
      const [rows] = await sequelize.query(
        `SELECT conversation_id, unread_count
         FROM unread_counters
         WHERE user_id = :userId AND conversation_id IN (:convIds)`,
        {
          replacements: { userId, convIds: conversationIds },
          type: (sequelize as any).QueryTypes.SELECT,
        },
      );

      const rowsArray = Array.isArray(rows) ? rows : [];
      if (rowsArray.length > 0) {
        const counts: UnreadCountMap = {};
        rowsArray.forEach((row: any) => {
          counts[row.conversation_id] = Math.max(0, Number(row.unread_count) || 0);
        });
        return counts;
      }
    } catch (error) {
      logger.debug(
        "Denormalized counts not available:",
        error instanceof Error ? error.message : "Unknown error",
      );
    }
    return null;
  }

  /**
   * Get counts from denormalized table with result wrapper
   */
  private static async getDenormalizedCounts(
    userId: string,
    conversationIds: string[],
  ): Promise<{ used: boolean; result: UnreadCountResult }> {
    const denormCounts = await this.tryDenormalizedCounts(userId, conversationIds);

    if (denormCounts) {
      // Ensure all conversations have counts
      conversationIds.forEach((convId) => {
        if (!(convId in denormCounts)) {
          denormCounts[convId] = 0;
        }
      });

      const total = Object.values(denormCounts).reduce((sum, count) => sum + count, 0);

      return {
        used: true,
        result: { total, byConversation: denormCounts },
      };
    }

    return { used: false, result: { total: 0, byConversation: {} } };
  }

  /**
   * Get denormalized count for a single conversation
   */
  private static async getDenormalizedCount(
    conversationId: string,
    userId: string,
  ): Promise<number> {
    try {
      const [rows] = await sequelize.query(
        `SELECT unread_count FROM unread_counters
         WHERE conversation_id = :convId AND user_id = :userId`,
        {
          replacements: { convId: conversationId, userId },
          type: (sequelize as any).QueryTypes.SELECT,
        },
      );

      const rowsArray = Array.isArray(rows) ? rows : [];
      return rowsArray.length > 0
        ? Math.max(0, Number((rowsArray[0] as any).unread_count) || 0)
        : 0;
    } catch (error) {
      return 0;
    }
  }

  /**
   * Compute unread counts using database queries
   */
  private static async getComputedCounts(
    userId: string,
    conversationIds: string[],
  ): Promise<UnreadCountResult> {
    const byConversation = await this.computeUnreadCounts(userId, conversationIds);
    const total = Object.values(byConversation).reduce((sum, count) => sum + count, 0);

    return { total, byConversation };
  }

  /**
   * Compute unread counts for conversations
   */
  private static async computeUnreadCounts(
    userId: string,
    conversationIds: string[],
  ): Promise<UnreadCountMap> {
    const counts: UnreadCountMap = {};

    // Try different methods for computing unread counts

    // Method 1: Try using opened_status field
    const isPostgres =
      typeof (sequelize as any).getDialect === "function" &&
      (sequelize as any).getDialect() === "postgres";
    try {
      const openedKeyMissingLiteral = isPostgres
        ? (sequelize as any).literal(`(opened_status::jsonb ->> '${userId}') IS NULL`)
        : (sequelize as any).literal(
            `JSON_EXTRACT(CAST(opened_status AS JSON), '$.\"${userId}\"') IS NULL`,
          );
      const unreadCounts = await Message.findAll({
        attributes: [
          "conversation_id",
          [(sequelize as any).fn("COUNT", (sequelize as any).col("id")), "unread_count"],
        ],
        where: {
          conversation_id: { [Op.in]: conversationIds },
          recipient_id: userId,
          [Op.or]: [{ opened_status: null }, { opened_status: {} }, openedKeyMissingLiteral],
        },
        group: ["conversation_id"],
        raw: true,
      });

      (unreadCounts as any[]).forEach((item) => {
        counts[item.conversation_id] = Math.max(0, parseInt(item.unread_count) || 0);
      });
    } catch (error) {
      logger.debug("opened_status method failed, trying read_status:", error);

      // Method 2: Try using read_status field
      try {
        const readKeyMissingLiteral = isPostgres
          ? (sequelize as any).literal(`(read_status::jsonb ->> '${userId}') IS NULL`)
          : (sequelize as any).literal(
              `JSON_EXTRACT(CAST(read_status AS JSON), '$.\"${userId}\"') IS NULL`,
            );
        const unreadCounts = await Message.findAll({
          attributes: [
            "conversation_id",
            [(sequelize as any).fn("COUNT", (sequelize as any).col("id")), "unread_count"],
          ],
          where: {
            conversation_id: { [Op.in]: conversationIds },
            recipient_id: userId,
            [Op.or]: [{ read_status: null }, { read_status: {} }, readKeyMissingLiteral],
          },
          group: ["conversation_id"],
          raw: true,
        });

        (unreadCounts as any[]).forEach((item) => {
          counts[item.conversation_id] = Math.max(0, parseInt(item.unread_count) || 0);
        });
      } catch (error) {
        logger.debug("read_status method failed, trying is_read field:", error);

        // Method 3: Try using is_read boolean field
        try {
          const [unreadRows] = await sequelize.query(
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
          );

          const unreadRowsArray = Array.isArray(unreadRows) ? unreadRows : [];
          unreadRowsArray.forEach((item: any) => {
            counts[item.conversation_id] = Math.max(0, parseInt(item.unread_count) || 0);
          });
        } catch (error) {
          logger.warn("All unread count calculation methods failed:", error);
        }
      }
    }

    // Ensure all conversations have counts
    conversationIds.forEach((convId) => {
      if (!(convId in counts)) {
        counts[convId] = 0;
      }
    });

    return counts;
  }

  /**
   * Perform consistency check with sampling
   */
  private static async performConsistencyCheck(
    userId: string,
    conversationIds: string[],
    denormCounts: UnreadCountMap,
  ): Promise<void> {
    // Only perform consistency check on sample (10% chance)
    if (Math.random() > this.CONSISTENCY_CHECK_SAMPLE_RATE) {
      return;
    }

    logger.debug("Performing consistency check", { userId });
    const sampleConvIds = conversationIds.slice(
      0,
      Math.min(this.MAX_SAMPLE_SIZE, conversationIds.length),
    );
    let needsSync = false;

    for (const convId of sampleConvIds) {
      try {
        const actualCount = await recalculateUnreadCount(convId, userId);
        const denormCount = denormCounts[convId] || 0;

        if (actualCount !== denormCount) {
          logger.warn("Stale data detected, syncing", {
            userId,
            conversationId: convId,
            denormCount,
            actualCount,
          });

          await syncUnreadCount(convId, userId);
          denormCounts[convId] = actualCount; // Update in-memory count
          needsSync = true;
        }
      } catch (error) {
        logger.error("Sync error during consistency check", {
          userId,
          convId,
          error: error instanceof Error ? error.message : "Unknown error",
        });
      }
    }

    if (needsSync) {
      logger.info("Corrected stale unread counts", { userId });
    }
  }
}
