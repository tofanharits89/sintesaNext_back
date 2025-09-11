/**
 * Unread Count Manager
 * Centralized utility for managing unread message counts with consistency guarantees
 */

import sequelize from "../config/sequelize.ts";
import { Op } from "sequelize";
import logger from "../config/logger.ts";

/**
 * Safely increment unread count for a user in a conversation
 * @param {string} conversationId - The conversation ID
 * @param {string} userId - The user ID to increment count for
 * @param {number} increment - Number to increment by (default: 1)
 * @returns {Promise<boolean>} - Success status
 */
export const incrementUnreadCount = async (conversationId, userId, increment = 1) => {
  if (!conversationId || !userId || increment <= 0) {
    return false;
  }

  try {
    // Try to update existing counter
    const [affectedRows] = await sequelize.query(
      `UPDATE unread_counters 
       SET unread_count = unread_count + :increment, updated_at = NOW()
       WHERE conversation_id = :conversationId AND user_id = :userId`,
      {
        replacements: { conversationId, userId, increment },
        type: sequelize.QueryTypes.UPDATE
      }
    );

    // If no rows were affected, create a new counter
    if (affectedRows === 0) {
      await sequelize.query(
        `INSERT INTO unread_counters (id, conversation_id, user_id, unread_count, created_at, updated_at)
         VALUES (UUID(), :conversationId, :userId, :increment, NOW(), NOW())
         ON DUPLICATE KEY UPDATE 
         unread_count = unread_count + VALUES(unread_count),
         updated_at = VALUES(updated_at)`,
        {
          replacements: { conversationId, userId, increment }
        }
      );
    }

    logger.info(`[UnreadCount] Incremented by ${increment}`, {
      conversationId,
      userId,
      increment,
      affectedRows,
      action: 'increment'
    });
    return true;
  } catch (error) {
    logger.debug("Failed to increment unread count (table may not exist)", { 
      error: error.message,
      conversationId,
      userId,
      increment
    });
    return false;
  }
};

/**
 * Safely decrement unread count for a user in a conversation
 * @param {string} conversationId - The conversation ID
 * @param {string} userId - The user ID to decrement count for
 * @param {number} decrement - Number to decrement by (default: 1)
 * @returns {Promise<boolean>} - Success status
 */
export const decrementUnreadCount = async (conversationId, userId, decrement = 1) => {
  if (!conversationId || !userId || decrement <= 0) {
    return false;
  }

  try {
    const [affectedRows] = await sequelize.query(
      `UPDATE unread_counters 
       SET unread_count = GREATEST(0, unread_count - :decrement), updated_at = NOW()
       WHERE conversation_id = :conversationId AND user_id = :userId`,
      {
        replacements: { conversationId, userId, decrement },
        type: sequelize.QueryTypes.UPDATE
      }
    );

    logger.info(`[UnreadCount] Decremented by ${decrement}`, {
      conversationId,
      userId,
      decrement,
      affectedRows,
      action: 'decrement'
    });
    return affectedRows > 0;
  } catch (error) {
    logger.debug("Failed to decrement unread count (table may not exist)", { 
      error: error.message,
      conversationId,
      userId,
      decrement
    });
    return false;
  }
};

/**
 * Reset unread count to zero for a user in a conversation
 * @param {string} conversationId - The conversation ID
 * @param {string} userId - The user ID to reset count for
 * @returns {Promise<boolean>} - Success status
 */
export const resetUnreadCount = async (conversationId, userId) => {
  if (!conversationId || !userId) {
    return false;
  }

  try {
    const [affectedRows] = await sequelize.query(
      `UPDATE unread_counters 
       SET unread_count = 0, updated_at = NOW()
       WHERE conversation_id = :conversationId AND user_id = :userId`,
      {
        replacements: { conversationId, userId },
        type: sequelize.QueryTypes.UPDATE
      }
    );

    // If no rows were affected, create a new counter with 0
    if (affectedRows === 0) {
      await sequelize.query(
        `INSERT INTO unread_counters (id, conversation_id, user_id, unread_count, created_at, updated_at)
         VALUES (UUID(), :conversationId, :userId, 0, NOW(), NOW())
         ON DUPLICATE KEY UPDATE 
         unread_count = 0,
         updated_at = NOW()`,
        {
          replacements: { conversationId, userId }
        }
      );
    }

    logger.info(`[UnreadCount] Reset to 0`, {
      conversationId,
      userId,
      affectedRows,
      action: 'reset'
    });
    return true;
  } catch (error) {
    logger.debug("Failed to reset unread count (table may not exist)", { 
      error: error.message,
      conversationId,
      userId
    });
    return false;
  }
};

/**
 * Get current unread count for a user in a conversation
 * @param {string} conversationId - The conversation ID
 * @param {string} userId - The user ID
 * @param {boolean} autoSync - Whether to auto-sync if inconsistency detected
 * @returns {Promise<number>} - Current unread count
 */
export const getUnreadCount = async (conversationId, userId, autoSync = true) => {
  if (!conversationId || !userId) {
    return 0;
  }

  try {
    const [rows] = await sequelize.query(
      `SELECT unread_count FROM unread_counters 
       WHERE conversation_id = :conversationId AND user_id = :userId`,
      {
        replacements: { conversationId, userId },
        type: sequelize.QueryTypes.SELECT
      }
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
          action: 'auto_sync'
        });
        
        await syncUnreadCount(conversationId, userId);
        return actualCount;
      }
    }

    return storedCount;
  } catch (error) {
    logger.debug("Failed to get unread count (table may not exist)", { 
      error: error.message,
      conversationId,
      userId
    });
    return 0;
  }
};

/**
 * Initialize unread counters for both participants in a conversation
 * @param {string} conversationId - The conversation ID
 * @param {string} senderId - The sender user ID
 * @param {string} recipientId - The recipient user ID
 * @returns {Promise<boolean>} - Success status
 */
export const initializeUnreadCounters = async (conversationId, senderId, recipientId) => {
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
        replacements: { conversationId, senderId, recipientId }
      }
    );

    logger.info(`[UnreadCount] Initialized counters`, {
      conversationId,
      senderId,
      recipientId,
      action: 'initialize'
    });
    return true;
  } catch (error) {
    logger.debug("Failed to initialize unread counters (table may not exist)", { 
      error: error.message,
      conversationId,
      senderId,
      recipientId
    });
    return false;
  }
};

/**
 * Recalculate unread count from actual messages (for consistency checks)
 * @param {string} conversationId - The conversation ID
 * @param {string} userId - The user ID
 * @returns {Promise<number>} - Calculated unread count
 */
export const recalculateUnreadCount = async (conversationId, userId) => {
  if (!conversationId || !userId) {
    return 0;
  }

  try {
    // Use read_status JSON field to count unread messages
    const jsonPath = `$."${userId}"`;
      const query = `
        SELECT COUNT(*) as count FROM messages 
        WHERE conversation_id = ? 
          AND recipient_id = ? 
          AND is_deleted = 0
          AND (
            read_status IS NULL
            OR read_status = ''
            OR JSON_EXTRACT(CAST(read_status AS JSON), ?) IS NULL
          )
      `;
    
    const [rows] = await sequelize.query(query, {
        replacements: [conversationId, userId, jsonPath],
        type: sequelize.QueryTypes.SELECT
      });

    const actualCount = rows[0].count;
    logger.info(`Recalculated unread count for conversation ${conversationId}, user ${userId}: ${actualCount} (using read_status_json)`);
    
    return actualCount;
  } catch (error) {
    logger.warn("Failed to recalculate unread count", { 
      error: error.message,
      conversationId,
      userId
    });
    return 0;
  }
};

/**
 * Sync denormalized unread counter with actual message count
 * @param {string} conversationId - The conversation ID
 * @param {string} userId - The user ID
 * @returns {Promise<boolean>} - Success status
 */
export const syncUnreadCount = async (conversationId, userId) => {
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
        replacements: { conversationId, userId, actualCount }
      }
    );

    logger.info(`[UnreadCount] Synced to actual count`, {
      conversationId,
      userId,
      actualCount,
      action: 'sync'
    });
    return true;
  } catch (error) {
    logger.debug("Failed to sync unread count", { 
      error: error.message,
      conversationId,
      userId
    });
    return false;
  }
};