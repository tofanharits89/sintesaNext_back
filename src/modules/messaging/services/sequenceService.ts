/**
 * Message Sequence Service
 * Handles sequence-based message ordering and retrieval
 * Ensures consistent message ordering across client reconnects
 */

import { Op, QueryTypes } from 'sequelize';
import sequelize from '../../../config/sequelize.js';
import { Message } from '../../../models/index.js';
import logger from '../../../config/logger.js';

export interface SequenceRange {
  fromSequence?: number;
  toSequence?: number;
  limit?: number;
}

export interface SequenceQueryResult {
  messages: any[];
  sequenceRange: {
    minSequence: number;
    maxSequence: number;
    messageCount: number;
  };
  hasMore: boolean;
  nextSequence?: number;
}

export class SequenceService {
  /**
   * Get messages by sequence range
   * Ensures consistent ordering independent of network reconnects
   */
  static async getMessagesBySequence(
    conversationId: string,
    userId: string,
    options: {
      fromSequence?: number;
      limit?: number;
      descending?: boolean;
    } = {},
  ): Promise<SequenceQueryResult> {
    try {
      const limit = Math.min(Math.max(options.limit || 25, 1), 100);
      const fromSeq = options.fromSequence || 0;
      const descending = options.descending ?? false;

      // Get total count in conversation
      const [countResult] = (await sequelize.query(
        `SELECT COUNT(*) as total, MAX(sequence) as max_sequence, MIN(sequence) as min_sequence
         FROM messages
         WHERE conversation_id = :conversationId`,
        {
          replacements: { conversationId },
          type: QueryTypes.SELECT,
        },
      )) as any[];

      const totalMessages = countResult?.total || 0;
      const maxSequence = countResult?.max_sequence || 0;
      const minSequence = countResult?.min_sequence || 0;

      // Query messages
      const query = descending
        ? `SELECT m.*, u.username, u.name, u.role
           FROM messages m
           LEFT JOIN users u ON m.sender_id = u.id
           WHERE m.conversation_id = :conversationId
             AND m.sequence <= :fromSequence
           ORDER BY m.sequence DESC
           LIMIT :limit`
        : `SELECT m.*, u.username, u.name, u.role
           FROM messages m
           LEFT JOIN users u ON m.sender_id = u.id
           WHERE m.conversation_id = :conversationId
             AND m.sequence >= :fromSequence
           ORDER BY m.sequence ASC
           LIMIT :limit`;

      const [rows] = (await sequelize.query(query, {
        replacements: {
          conversationId,
          fromSequence: fromSeq,
          limit: limit + 1, // +1 to detect hasMore
        },
        type: QueryTypes.SELECT,
      })) as any[];

      const messages = (rows as any[]).slice(0, limit);
      const hasMore = (rows as any[]).length > limit;

      // Determine next sequence for pagination
      let nextSequence: number | undefined;
      if (hasMore && messages.length > 0) {
        const lastMsg = messages[messages.length - 1];
        nextSequence = descending ? lastMsg.sequence - 1 : lastMsg.sequence + 1;
      }

      // Format response
      const result: SequenceQueryResult = {
        messages: messages.map((msg: any) => ({
          id: msg.id,
          conversationId: msg.conversation_id,
          content: msg.content,
          senderId: msg.sender_id,
          sender: {
            id: msg.sender_id,
            username: msg.username,
            name: msg.name,
            role: msg.role,
          },
          senderType: msg.sender_type,
          sequence: msg.sequence,
          timestamp: msg.timestamp || msg.created_at,
          createdAt: msg.created_at,
          readStatus: msg.read_status,
          deliveredStatus: msg.delivered_status,
          isRead: !!msg.read_status?.[userId],
          isDelivered: !!msg.delivered_status?.[userId],
        })),
        sequenceRange: {
          minSequence,
          maxSequence,
          messageCount: totalMessages,
        },
        hasMore,
        nextSequence,
      };

      return result;
    } catch (error) {
      logger.error('[SequenceService] Error querying messages by sequence:', error);
      throw error;
    }
  }

  /**
   * Get next unread sequence for a conversation
   */
  static async getNextUnreadSequence(
    conversationId: string,
    userId: string,
  ): Promise<number> {
    try {
      const [result] = (await sequelize.query(
        `SELECT COALESCE(MIN(m.sequence), 0) as next_unread
         FROM messages m
         WHERE m.conversation_id = :conversationId
           AND (m.read_status->>:userId IS NULL OR m.read_status->>:userId = '')`,
        {
          replacements: { conversationId, userId },
          type: QueryTypes.SELECT,
        },
      )) as any[];

      return result?.next_unread || 0;
    } catch (error) {
      logger.error('[SequenceService] Error getting next unread sequence:', error);
      throw error;
    }
  }

  /**
   * Validate sequence continuity in a conversation
   */
  static async validateSequenceContinuity(
    conversationId: string,
  ): Promise<{
    isContinuous: boolean;
    gaps: Array<{ start: number; end: number }>;
    details: {
      minSequence: number;
      maxSequence: number;
      expectedCount: number;
      actualCount: number;
    };
  }> {
    try {
      const [result] = (await sequelize.query(
        `SELECT 
           MIN(sequence) as min_seq,
           MAX(sequence) as max_seq,
           COUNT(*) as actual_count
         FROM messages
         WHERE conversation_id = :conversationId`,
        {
          replacements: { conversationId },
          type: QueryTypes.SELECT,
        },
      )) as any[];

      const minSeq = result?.min_seq || 0;
      const maxSeq = result?.max_seq || 0;
      const actualCount = result?.actual_count || 0;
      const expectedCount = maxSeq - minSeq + 1;

      const isContinuous = actualCount === expectedCount;

      // Find gaps if any
      const gaps: Array<{ start: number; end: number }> = [];

      if (!isContinuous) {
        const [gapResults] = (await sequelize.query(
          `SELECT 
             m1.sequence + 1 as gap_start,
             m2.sequence - 1 as gap_end
           FROM messages m1
           JOIN messages m2 ON m1.conversation_id = m2.conversation_id
           WHERE m1.conversation_id = :conversationId
             AND m2.sequence = (
               SELECT MIN(m3.sequence)
               FROM messages m3
               WHERE m3.conversation_id = :conversationId
                 AND m3.sequence > m1.sequence
             )
             AND m2.sequence - m1.sequence > 1`,
          {
            replacements: { conversationId },
            type: QueryTypes.SELECT,
          },
        )) as any[];

        gaps.push(
          ...(gapResults as any[]).map((r: any) => ({
            start: r.gap_start,
            end: r.gap_end,
          })),
        );
      }

      return {
        isContinuous,
        gaps,
        details: {
          minSequence: minSeq,
          maxSequence: maxSeq,
          expectedCount,
          actualCount,
        },
      };
    } catch (error) {
      logger.error('[SequenceService] Error validating sequence continuity:', error);
      throw error;
    }
  }

  /**
   * Get message by sequence (for verification)
   */
  static async getMessageBySequence(
    conversationId: string,
    sequence: number,
  ): Promise<any | null> {
    try {
      const [result] = (await sequelize.query(
        `SELECT m.*, u.username, u.name, u.role
         FROM messages m
         LEFT JOIN users u ON m.sender_id = u.id
         WHERE m.conversation_id = :conversationId
           AND m.sequence = :sequence
         LIMIT 1`,
        {
          replacements: { conversationId, sequence },
          type: QueryTypes.SELECT,
        },
      )) as any[];

      return result || null;
    } catch (error) {
      logger.error('[SequenceService] Error getting message by sequence:', error);
      throw error;
    }
  }
}

export default SequenceService;
