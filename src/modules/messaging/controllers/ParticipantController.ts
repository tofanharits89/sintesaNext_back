/**
 * ParticipantController - Thin HTTP layer for participant management
 * Refactored from messaging.controller.ts following Phase 2 plan
 * Uses facade pattern to maintain API compatibility
 */

import { Request, Response } from "express";
import logger from "../../../config/logger.js";
import { UnreadValidationService } from "../services/unreadValidationService.js";
import SequenceService from "../services/sequenceService.js";

/**
 * ParticipantController - Thin HTTP handlers for participant operations
 */
export class ParticipantController {
  /**
   * Admin endpoint to check unread count consistency
   */
  static async checkUnreadConsistency(req: Request | any, res: Response | any): Promise<void> {
    try {
      const userId = (req as any).user.id;
      const { conversationId } = (req as any).query || {};

      // Get user's accessible conversations
      const { ConversationParticipant } = require("../../../models/index.js");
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

      const { recalculateUnreadCount, syncUnreadCount } = require("../../../utils/unreadCountManager.js");
      const sequelize = require("../../../config/sequelize.js");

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

      res.json({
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
      res.status(500).json({ success: false, error: "Failed to check consistency" });
    }
  }

  /**
   * Validate unread count for specific conversation
   */
  static async validateUnreadCount(req: Request | any, res: Response | any): Promise<void> {
    try {
      const userId = (req as any).user.id;
      const { conversationId } = (req as any).params;

      // Verify access
      const { ConversationParticipant } = require("../../../models/index.js");
      const hasAccess = await (ConversationParticipant as any).findOne({
        where: { conversation_id: conversationId, user_id: userId },
      });
      if (!hasAccess) {
        res.status(403).json({ success: false, error: "Access denied to this conversation" });
        return;
      }

      const result = await UnreadValidationService.validateConversation(userId, conversationId);

      res.json({
        success: true,
        data: result,
      });
    } catch (error: any) {
      logger.error("Error validating unread count:", error);
      res.status(500).json({ success: false, error: "Failed to validate unread count" });
    }
  }

  /**
   * Validate all unread counts for user
   */
  static async validateUserUnreadCounts(req: Request | any, res: Response | any): Promise<void> {
    try {
      const userId = (req as any).user.id;

      const result = await UnreadValidationService.validateUserConversations(userId);

      res.json({
        success: true,
        data: result,
      });
    } catch (error: any) {
      logger.error("Error validating user unread counts:", error);
      res.status(500).json({ success: false, error: "Failed to validate unread counts" });
    }
  }

  /**
   * Fix unread count for conversation (admin endpoint)
   */
  static async fixUnreadCount(req: Request | any, res: Response | any): Promise<void> {
    try {
      const userId = (req as any).user.id;
      const { conversationId } = (req as any).params;

      // Verify access
      const { ConversationParticipant } = require("../../../models/index.js");
      const hasAccess = await (ConversationParticipant as any).findOne({
        where: { conversation_id: conversationId, user_id: userId },
      });
      if (!hasAccess) {
        res.status(403).json({ success: false, error: "Access denied to this conversation" });
        return;
      }

      const result = await UnreadValidationService.fixUnreadCount(userId, conversationId);

      logger.info("Fixed unread count", {
        userId,
        conversationId,
        corrected: result.corrected,
        previousCount: result.previousCount,
        newCount: result.newCount,
      });

      res.json({
        success: true,
        data: result,
      });
    } catch (error: any) {
      logger.error("Error fixing unread count:", error);
      res.status(500).json({ success: false, error: "Failed to fix unread count" });
    }
  }

  /**
   * Get messages by sequence range (Phase 4 - Sequence-based ordering)
   * Ensures consistent message ordering independent of network state
   */
  static async getMessagesBySequence(req: Request | any, res: Response | any): Promise<void> {
    try {
      const { conversationId } = (req as any).params;
      const userId = (req as any).user.id;

      // Verify access
      const { ConversationParticipant } = require("../../../models/index.js");
      const hasAccess = await (ConversationParticipant as any).findOne({
        where: { conversation_id: conversationId, user_id: userId },
      });
      if (!hasAccess) {
        res.status(403).json({ success: false, error: "Access denied to this conversation" });
        return;
      }

      const { fromSequence, limit, descending } = req.query;

      const result = await SequenceService.getMessagesBySequence(conversationId, userId, {
        fromSequence: fromSequence ? Number(fromSequence) : 0,
        limit: limit ? Math.min(Number(limit), 100) : 25,
        descending: descending === "true",
      });

      res.json({
        success: true,
        data: result,
      });
    } catch (error: any) {
      logger.error("Error getting messages by sequence:", error);
      res.status(500).json({ success: false, error: "Failed to fetch messages" });
    }
  }

  /**
   * Get next unread sequence for conversation
   */
  static async getNextUnreadSequence(req: Request | any, res: Response | any): Promise<void> {
    try {
      const { conversationId } = (req as any).params;
      const userId = (req as any).user.id;

      // Verify access
      const { ConversationParticipant } = require("../../../models/index.js");
      const hasAccess = await (ConversationParticipant as any).findOne({
        where: { conversation_id: conversationId, user_id: userId },
      });
      if (!hasAccess) {
        res.status(403).json({ success: false, error: "Access denied to this conversation" });
        return;
      }

      const nextSequence = await SequenceService.getNextUnreadSequence(conversationId, userId);

      res.json({
        success: true,
        data: { nextUnreadSequence: nextSequence },
      });
    } catch (error: any) {
      logger.error("Error getting next unread sequence:", error);
      res.status(500).json({ success: false, error: "Failed to get unread sequence" });
    }
  }

  /**
   * Validate sequence continuity (admin endpoint)
   */
  static async validateSequenceContinuity(req: Request | any, res: Response | any): Promise<void> {
    try {
      const { conversationId } = (req as any).params;
      const userId = (req as any).user.id;

      // Verify access
      const { ConversationParticipant } = require("../../../models/index.js");
      const hasAccess = await (ConversationParticipant as any).findOne({
        where: { conversation_id: conversationId, user_id: userId },
      });
      if (!hasAccess) {
        res.status(403).json({ success: false, error: "Access denied to this conversation" });
        return;
      }

      const result = await SequenceService.validateSequenceContinuity(conversationId);

      if (!result.isContinuous && result.gaps.length > 0) {
        logger.warn("Sequence continuity issue detected", {
          conversationId,
          gaps: result.gaps,
          details: result.details,
        });
      }

      res.json({
        success: true,
        data: result,
      });
    } catch (error: any) {
      logger.error("Error validating sequence continuity:", error);
      res.status(500).json({ success: false, error: "Failed to validate sequences" });
    }
  }
}

export default ParticipantController;
