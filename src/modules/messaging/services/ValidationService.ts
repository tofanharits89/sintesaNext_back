/**
 * ValidationService - Centralized input validation for messaging module
 * Extracted from messaging.controller.ts for better separation of concerns
 */

import {
  sanitizePaginationParams,
  sanitizeConversationId,
  sanitizeMessageIds,
  sanitizeMessageContent,
  sanitizeUserId,
} from "../../../utils/inputSanitization.js";

/**
 * Pagination parameters interface
 */
export interface PaginationParams {
  page: number;
  limit: number;
}

/**
 * Message send parameters interface
 */
export interface MessageSendParams {
  recipientId?: string;
  content?: string;
  conversationId?: string;
  clientTimestamp?: string | number | null;
  messageHash?: string;
  tempId?: string;
}

/**
 * Sequence retrieval parameters interface
 */
export interface SequenceParams {
  fromSequence?: number;
  limit?: number;
  descending?: boolean;
}

/**
 * Validation result interface
 */
export interface ValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * ValidationService - Handles all input validation and sanitization
 */
export class ValidationService {
  /**
   * Sanitize and validate pagination parameters
   * @param pageParam - Page parameter from request
   * @param limitParam - Limit parameter from request
   * @returns Sanitized pagination parameters
   */
  sanitizePaginationParams(
    pageParam?: any,
    limitParam?: any,
  ): PaginationParams {
    return sanitizePaginationParams(pageParam, limitParam);
  }

  /**
   * Sanitize conversation ID
   * @param conversationId - Raw conversation ID
   * @returns Sanitized conversation ID
   */
  sanitizeConversationId(conversationId: any): string {
    return sanitizeConversationId(conversationId);
  }

  /**
   * Sanitize message IDs array
   * @param messageIds - Raw message IDs
   * @returns Sanitized message IDs array
   */
  sanitizeMessageIds(messageIds: any): string[] {
    return sanitizeMessageIds(messageIds);
  }

  /**
   * Sanitize message content
   * @param content - Raw message content
   * @returns Sanitized message content
   */
  sanitizeMessageContent(content: any): string {
    return sanitizeMessageContent(content);
  }

  /**
   * Sanitize user ID
   * @param userId - Raw user ID
   * @returns Sanitized user ID
   */
  sanitizeUserId(userId: any): string {
    return sanitizeUserId(userId);
  }

  /**
   * Validate message send parameters
   * @param params - Raw message send parameters
   * @returns Validation result
   */
  validateMessageSendParams(params: MessageSendParams): ValidationResult {
    const { recipientId, content, conversationId } = params;

    if (!content || content.trim().length === 0) {
      return { valid: false, error: "Message content is required" };
    }

    if (!recipientId && !conversationId) {
      return {
        valid: false,
        error: "Either recipientId or conversationId is required",
      };
    }

    return { valid: true };
  }

  /**
   * Validate UUID format
   * @param id - ID to validate
   * @returns True if valid UUID, false otherwise
   */
  isValidUUID(id: string): boolean {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    return uuidRegex.test(id);
  }

  /**
   * Validate sequence parameters
   * @param params - Raw sequence parameters
   * @returns Sanitized sequence parameters
   */
  sanitizeSequenceParams(params: any): SequenceParams {
    const fromSequence = params?.fromSequence ? Number(params.fromSequence) : 0;
    const limit = params?.limit ? Math.min(Number(params.limit), 100) : 25;
    const descending = params?.descending === "true";

    return {
      fromSequence,
      limit,
      descending,
    };
  }

  /**
   * Validate message IDs array
   * @param messageIds - Message IDs to validate
   * @returns Validation result
   */
  validateMessageIdsArray(messageIds: any): ValidationResult {
    if (!messageIds || !Array.isArray(messageIds)) {
      return { valid: false, error: "messageIds array is required" };
    }
    return { valid: true };
  }
}

export default ValidationService;
