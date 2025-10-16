/**
 * Unread Count Validation Service
 * Ensures consistency between stored unread counts and actual unread messages
 */

import { Op, QueryTypes } from 'sequelize';
import sequelize from '../../../config/sequelize.js';
import { Message, Conversation, ConversationParticipant } from '../../../models/index.js';
import logger from '../../../config/logger.js';
import MessagingLogger from '../../../utils/messagingLogger.js';

export interface UnreadValidationResult {
  userId: string;
  conversationId: string;
  storedCount: number;
  actualCount: number;
  drift: number;
  isDrifted: boolean;
  details: {
    unreadMessages: number;
    readMessages: number;
    totalMessages: number;
  };
}

export interface ValidationSummary {
  totalConversations: number;
  consistentConversations: number;
  driftedConversations: number;
  totalDrift: number;
  conversationsWithDrift: UnreadValidationResult[];
  timestamp: string;
}

export class UnreadValidationService {
  /**
   * Validate unread count for a specific conversation
   */
  static async validateConversation(
    userId: string,
    conversationId: string,
  ): Promise<UnreadValidationResult> {
    try {
      // Get actual unread messages count
      const unreadMessages = await this.getActualUnreadCount(
        conversationId,
        userId,
      );

      // Get stored count from database or cache
      const storedCount = await this.getStoredUnreadCount(
        conversationId,
        userId,
      );

      const drift = Math.abs(storedCount - unreadMessages);
      const isDrifted = drift > 0;

      // Get detailed breakdown
      const [results] = (await sequelize.query(
        `SELECT 
           COUNT(CASE WHEN m.read_status->>:userId IS NULL THEN 1 END) as unread_count,
           COUNT(CASE WHEN m.read_status->>:userId IS NOT NULL THEN 1 END) as read_count,
           COUNT(*) as total_count
         FROM messages m
         WHERE m.conversation_id = :conversationId`,
        {
          replacements: { userId, conversationId },
          type: QueryTypes.SELECT,
        },
      )) as any[];

      if (isDrifted) {
        logger.warn('[UnreadValidation] Unread count drift detected', {
          userId,
          conversationId,
          storedCount,
          actualCount: unreadMessages,
          drift,
        });
      }

      MessagingLogger.logUnreadSync({
        userId,
        conversationId,
        totalCount: unreadMessages,
        duration: 0,
        drift: isDrifted ? drift : 0,
      });

      return {
        userId,
        conversationId,
        storedCount,
        actualCount: unreadMessages,
        drift,
        isDrifted,
        details: {
          unreadMessages: results?.unread_count || 0,
          readMessages: results?.read_count || 0,
          totalMessages: results?.total_count || 0,
        },
      };
    } catch (error) {
      logger.error('[UnreadValidation] Error validating conversation', {
        userId,
        conversationId,
        error,
      });
      throw error;
    }
  }

  /**
   * Validate all conversations for a user
   */
  static async validateUserConversations(
    userId: string,
  ): Promise<ValidationSummary> {
    try {
      const startTime = Date.now();

      // Get all conversations for user
      const conversations = await ConversationParticipant.findAll({
        where: { user_id: userId },
        attributes: ['conversation_id'],
        raw: true,
      });

      const conversationIds = conversations.map((c: any) => c.conversation_id);

      if (conversationIds.length === 0) {
        return {
          totalConversations: 0,
          consistentConversations: 0,
          driftedConversations: 0,
          totalDrift: 0,
          conversationsWithDrift: [],
          timestamp: new Date().toISOString(),
        };
      }

      // Validate each conversation
      const results = await Promise.all(
        conversationIds.map((convId: string) =>
          this.validateConversation(userId, convId),
        ),
      );

      const driftedConversations = results.filter((r) => r.isDrifted);
      const totalDrift = driftedConversations.reduce((sum, r) => sum + r.drift, 0);

      const duration = Date.now() - startTime;

      logger.info('[UnreadValidation] User validation complete', {
        userId,
        totalConversations: conversationIds.length,
        driftedCount: driftedConversations.length,
        totalDrift,
        durationMs: duration,
      });

      return {
        totalConversations: conversationIds.length,
        consistentConversations: results.length - driftedConversations.length,
        driftedConversations: driftedConversations.length,
        totalDrift,
        conversationsWithDrift: driftedConversations,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      logger.error('[UnreadValidation] Error validating user conversations', {
        userId,
        error,
      });
      throw error;
    }
  }

  /**
   * Fix unread count for a conversation
   * Sets the stored count to match actual unread count
   */
  static async fixUnreadCount(
    userId: string,
    conversationId: string,
  ): Promise<{
    success: boolean;
    previousCount: number;
    newCount: number;
    corrected: boolean;
  }> {
    try {
      const validation = await this.validateConversation(userId, conversationId);

      if (!validation.isDrifted) {
        return {
          success: true,
          previousCount: validation.storedCount,
          newCount: validation.actualCount,
          corrected: false,
        };
      }

      // Update to actual count
      await this.setStoredUnreadCount(
        conversationId,
        userId,
        validation.actualCount,
      );

      logger.info('[UnreadValidation] Unread count corrected', {
        userId,
        conversationId,
        previousCount: validation.storedCount,
        newCount: validation.actualCount,
        drift: validation.drift,
      });

      return {
        success: true,
        previousCount: validation.storedCount,
        newCount: validation.actualCount,
        corrected: true,
      };
    } catch (error) {
      logger.error('[UnreadValidation] Error fixing unread count', {
        userId,
        conversationId,
        error,
      });
      throw error;
    }
  }

  /**
   * Fix all drifted conversations for a user
   */
  static async fixUserUnreadCounts(userId: string): Promise<{
    total: number;
    corrected: number;
    totalDriftCorrected: number;
  }> {
    try {
      const startTime = Date.now();
      const validation = await this.validateUserConversations(userId);

      let corrected = 0;
      let totalDriftCorrected = 0;

      for (const driftedConv of validation.conversationsWithDrift) {
        const fix = await this.fixUnreadCount(userId, driftedConv.conversationId);
        if (fix.corrected) {
          corrected++;
          totalDriftCorrected += driftedConv.drift;
        }
      }

      const duration = Date.now() - startTime;

      logger.info('[UnreadValidation] User unread counts fixed', {
        userId,
        totalConversations: validation.totalConversations,
        corrected,
        totalDriftCorrected,
        durationMs: duration,
      });

      return {
        total: validation.totalConversations,
        corrected,
        totalDriftCorrected,
      };
    } catch (error) {
      logger.error('[UnreadValidation] Error fixing user unread counts', {
        userId,
        error,
      });
      throw error;
    }
  }

  /**
   * Get actual unread count from messages
   */
  private static async getActualUnreadCount(
    conversationId: string,
    userId: string,
  ): Promise<number> {
    const [result] = (await sequelize.query(
      `SELECT COUNT(*) as unread_count
       FROM messages
       WHERE conversation_id = :conversationId
         AND (read_status->>:userId IS NULL 
              OR read_status->>:userId = '')`,
      {
        replacements: { conversationId, userId },
        type: QueryTypes.SELECT,
      },
    )) as any[];

    return result?.unread_count || 0;
  }

  /**
   * Get stored unread count
   */
  private static async getStoredUnreadCount(
    conversationId: string,
    userId: string,
  ): Promise<number> {
    // This would fetch from your unread count storage
    // For now, we query messages table
    const [result] = (await sequelize.query(
      `SELECT COALESCE(unread_count, 0) as count
       FROM conversation_participants
       WHERE conversation_id = :conversationId
         AND user_id = :userId`,
      {
        replacements: { conversationId, userId },
        type: QueryTypes.SELECT,
      },
    )) as any[];

    return result?.count || 0;
  }

  /**
   * Set stored unread count
   */
  private static async setStoredUnreadCount(
    conversationId: string,
    userId: string,
    count: number,
  ): Promise<void> {
    await sequelize.query(
      `UPDATE conversation_participants
       SET unread_count = :count
       WHERE conversation_id = :conversationId
         AND user_id = :userId`,
      {
        replacements: { conversationId, userId, count },
        type: QueryTypes.UPDATE,
      },
    );
  }
}

export default UnreadValidationService;
