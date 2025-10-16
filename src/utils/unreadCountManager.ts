/**
 * Unread Count Manager
 * Centralized utility for managing unread message counts with consistency guarantees
 */

import sequelize from "../config/sequelize.js";
import { Op, QueryTypes } from "sequelize";
import logger from "../config/logger.js";

// Type definitions
interface UnreadCountRow {
  unread_count: number;
}

interface CountRow {
  count: number;
}

/**
 * Safely increment unread count for a user in a conversation
 * @param conversationId - The conversation ID
 * @param userId - The user ID to increment count for
 * @param increment - Number to increment by (default: 1)
 * @returns Success status
 */
export const incrementUnreadCount = async (
  conversationId: string,
  userId: string,
  increment: number = 1,
): Promise<boolean> => {
  if (!conversationId || !userId || increment <= 0) {
    return false;
  }

  try {
    // Try to update existing counter
    const [, metadata] = await sequelize.query(
      `UPDATE unread_counters
       SET unread_count = unread_count + :increment, updated_at = NOW()
       WHERE conversation_id = :conversationId AND user_id = :userId`,
      {
        replacements: { conversationId, userId, increment },
        type: QueryTypes.UPDATE,
      },
    );
    const affectedRows = (metadata as any).affectedRows || 0;

    // If no rows were affected, create a new counter
    if (affectedRows === 0) {
      await sequelize.query(
        `INSERT INTO unread_counters (id, conversation_id, user_id, unread_count, created_at, updated_at)
         VALUES (UUID(), :conversationId, :userId, :increment, NOW(), NOW())
         ON DUPLICATE KEY UPDATE
         unread_count = unread_count + VALUES(unread_count),
         updated_at = VALUES(updated_at)`,
        {
          replacements: { conversationId, userId, increment },
        },
      );
    }

    logger.info(`[UnreadCount] Incremented by ${increment}`, {
      conversationId,
      userId,
      increment,
      affectedRows,
      action: "increment",
    });
    return true;
  } catch (error: any) {
    logger.debug("Failed to increment unread count (table may not exist)", {
      error: error.message,
      conversationId,
      userId,
      increment,
    });
    return false;
  }
};

/**
 * Safely decrement unread count for a user in a conversation
 * @param conversationId - The conversation ID
 * @param userId - The user ID to decrement count for
 * @param decrement - Number to decrement by (default: 1)
 * @returns Success status
 */
export const decrementUnreadCount = async (
  conversationId: string,
  userId: string,
  decrement: number = 1,
): Promise<boolean> => {
  if (!conversationId || !userId || decrement <= 0) {
    return false;
  }

  try {
    const [, metadata] = await sequelize.query(
      `UPDATE unread_counters
       SET unread_count = GREATEST(0, unread_count - :decrement), updated_at = NOW()
       WHERE conversation_id = :conversationId AND user_id = :userId`,
      {
        replacements: { conversationId, userId, decrement },
        type: QueryTypes.UPDATE,
      },
    );
    const affectedRows = (metadata as any).affectedRows || 0;

    logger.info(`[UnreadCount] Decremented by ${decrement}`, {
      conversationId,
      userId,
      decrement,
      affectedRows,
      action: "decrement",
    });
    return affectedRows > 0;
  } catch (error: any) {
    logger.debug("Failed to decrement unread count (table may not exist)", {
      error: error.message,
      conversationId,
      userId,
      decrement,
    });
    return false;
  }
};

/**
 * Reset unread count to zero for a user in a conversation
 * @param conversationId - The conversation ID
 * @param userId - The user ID to reset count for
 * @returns Success status
 */
export const resetUnreadCount = async (
  conversationId: string,
  userId: string,
): Promise<boolean> => {
  if (!conversationId || !userId) {
    return false;
  }

  try {
    const [, metadata] = await sequelize.query(
      `UPDATE unread_counters
       SET unread_count = 0, updated_at = NOW()
       WHERE conversation_id = :conversationId AND user_id = :userId`,
      {
        replacements: { conversationId, userId },
        type: QueryTypes.UPDATE,
      },
    );
    const affectedRows = (metadata as any).affectedRows || 0;

    // If no rows were affected, create a new counter with 0
    if (affectedRows === 0) {
      await sequelize.query(
        `INSERT INTO unread_counters (id, conversation_id, user_id, unread_count, created_at, updated_at)
         VALUES (UUID(), :conversationId, :userId, 0, NOW(), NOW())
         ON DUPLICATE KEY UPDATE
         unread_count = 0,
         updated_at = NOW()`,
        {
          replacements: { conversationId, userId },
        },
      );
    }

    logger.info(`[UnreadCount] Reset to 0`, {
      conversationId,
      userId,
      affectedRows,
      action: "reset",
    });
    return true;
  } catch (error: any) {
    logger.debug("Failed to reset unread count (table may not exist)", {
      error: error.message,
      conversationId,
      userId,
    });
    return false;
  }
};

/**
 * Get current unread count for a user in a conversation
 * @param conversationId - The conversation ID
 * @param userId - The user ID
 * @param autoSync - Whether to auto-sync if inconsistency detected
 * @returns Current unread count
 */
export const getUnreadCount = async (
  conversationId: string,
  userId: string,
  autoSync: boolean = true,
): Promise<number> => {
  if (!conversationId || !userId) {
    return 0;
  }

  try {
    const rows = await sequelize.query<UnreadCountRow>(
      `SELECT unread_count FROM unread_counters
       WHERE conversation_id = :conversationId AND user_id = :userId`,
      {
        replacements: { conversationId, userId },
        type: QueryTypes.SELECT,
      },
    );

    const storedCount = rows.length > 0 ? Math.max(0, Number(rows[0].unread_count) || 0) : 0;

    // Auto-sync mechanism: check for inconsistencies
    if (autoSync) {
      const actualCount = await recalculateUnreadCount(conversationId, userId);

      // If there's a significant discrepancy, sync the counter
      if (Math.abs(storedCount - actualCount) > 0) {
        logger.info(`[UnreadCount] Inconsistency detected, syncing`, {
          conversationId,
          userId,
          storedCount,
          actualCount,
          action: "auto_sync",
        });

        await syncUnreadCount(conversationId, userId);
        return actualCount;
      }
    }

    return storedCount;
  } catch (error: any) {
    logger.debug("Failed to get unread count (table may not exist)", {
      error: error.message,
      conversationId,
      userId,
    });
    return 0;
  }
};

/**
 * Initialize unread counters for both participants in a conversation
 * @param conversationId - The conversation ID
 * @param senderId - The sender user ID
 * @param recipientId - The recipient user ID
 * @returns Success status
 */
export const initializeUnreadCounters = async (
  conversationId: string,
  senderId: string,
  recipientId: string,
): Promise<boolean> => {
  if (!conversationId || !senderId || !recipientId) {
    return false;
  }

  try {
    // Initialize counters for both participants
    await sequelize.query(
      `INSERT INTO unread_counters (id, conversation_id, user_id, unread_count, created_at, updated_at)
       VALUES
         (UUID(), :conversationId, :senderId, 0, NOW(), NOW()),
         (UUID(), :conversationId, :recipientId, 0, NOW(), NOW())
       ON DUPLICATE KEY UPDATE updated_at = NOW()`,
      {
        replacements: { conversationId, senderId, recipientId },
      },
    );

    logger.info(`[UnreadCount] Initialized counters`, {
      conversationId,
      senderId,
      recipientId,
      action: "initialize",
    });
    return true;
  } catch (error: any) {
    logger.debug("Failed to initialize unread counters (table may not exist)", {
      error: error.message,
      conversationId,
      senderId,
      recipientId,
    });
    return false;
  }
};

/**
 * Recalculate unread count from actual messages (for consistency checks)
 * @param conversationId - The conversation ID
 * @param userId - The user ID
 * @returns Calculated unread count
 */
export const recalculateUnreadCount = async (
  conversationId: string,
  userId: string,
): Promise<number> => {
  if (!conversationId || !userId) {
    return 0;
  }

  try {
    // Use read_status JSON field to count unread messages (dialect-aware)
    const isPostgres =
      typeof (sequelize as any).getDialect === "function" &&
      (sequelize as any).getDialect() === "postgres";

    const query = isPostgres
      ? `
        SELECT COUNT(*) as count FROM messages
        WHERE conversation_id = :conversationId
          AND recipient_id = :userId
          AND is_deleted = false
          AND (
            read_status IS NULL
            OR NOT (read_status::jsonb ? :userId)
          )
        `
      : `
        SELECT COUNT(*) as count FROM messages
        WHERE conversation_id = :conversationId
          AND recipient_id = :userId
          AND is_deleted = 0
          AND (
            read_status IS NULL
            OR read_status = ''
            OR JSON_EXTRACT(CAST(read_status AS JSON), '$."${userId}"') IS NULL
          )
        `;

    const rows = await (sequelize as any).query(query, {
      replacements: { conversationId, userId },
      type: (sequelize as any).QueryTypes.SELECT,
    });

    const actualCount = (rows as any)[0].count;
    logger.info(
      `Recalculated unread count for conversation ${conversationId}, user ${userId}: ${actualCount} (using read_status_json)`,
    );

    return actualCount;
  } catch (error: any) {
    logger.warn("Failed to recalculate unread count", {
      error: error.message,
      conversationId,
      userId,
    });
    return 0;
  }
};

/**
 * Sync denormalized unread counter with actual message count
 * @param conversationId - The conversation ID
 * @param userId - The user ID
 * @returns Success status
 */
export const syncUnreadCount = async (conversationId: string, userId: string): Promise<boolean> => {
  if (!conversationId || !userId) {
    return false;
  }

  try {
    const actualCount = await recalculateUnreadCount(conversationId, userId);

    await sequelize.query(
      `INSERT INTO unread_counters (id, conversation_id, user_id, unread_count, created_at, updated_at)
       VALUES (UUID(), :conversationId, :userId, :actualCount, NOW(), NOW())
       ON DUPLICATE KEY UPDATE
       unread_count = VALUES(unread_count),
       updated_at = VALUES(updated_at)`,
      {
        replacements: { conversationId, userId, actualCount },
      },
    );

    logger.info(`[UnreadCount] Synced to actual count`, {
      conversationId,
      userId,
      actualCount,
      action: "sync",
    });
    return true;
  } catch (error: any) {
    logger.debug("Failed to sync unread count", {
      error: error.message,
      conversationId,
      userId,
    });
    return false;
  }
};
