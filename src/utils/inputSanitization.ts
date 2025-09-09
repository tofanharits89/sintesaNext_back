/**
 * Input sanitization and validation utilities for security improvements
 * Provides comprehensive input cleaning, validation, and security checks
 */

import validator from "validator";
import DOMPurify from "isomorphic-dompurify";
import logger from "../config/logger.js";

// Minimal types to avoid importing Express types, keep compatibility
type AnyRecord = Record<string, any>;

/**
 * Sanitize string input by removing/escaping potentially dangerous characters
 */
export const sanitizeString = (
  input: unknown,
  options: {
    maxLength?: number;
    allowHtml?: boolean;
    trimWhitespace?: boolean;
    removeControlChars?: boolean;
  } = {}
): unknown => {
  if (typeof input !== "string") {
    return input;
  }

  const {
    maxLength = 10000,
    allowHtml = false,
    trimWhitespace = true,
    removeControlChars = true,
  } = options;

  let sanitized = input;

  if (trimWhitespace) {
    sanitized = sanitized.trim();
  }

  if (removeControlChars) {
    sanitized = sanitized.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
  }

  if (!allowHtml) {
    sanitized = DOMPurify.sanitize(sanitized, { ALLOWED_TAGS: [] }) as string;
  } else {
    sanitized = DOMPurify.sanitize(sanitized, {
      ALLOWED_TAGS: ["b", "i", "em", "strong", "u", "br", "p"],
      ALLOWED_ATTR: [],
    }) as string;
  }

  if (sanitized.length > maxLength) {
    sanitized = sanitized.substring(0, maxLength);
  }

  return sanitized;
};

/**
 * Validate and sanitize message content
 */
export const sanitizeMessageContent = (content: unknown): string => {
  if (!content || typeof content !== "string") {
    throw new Error("Message content must be a non-empty string");
  }

  const sanitized = sanitizeString(content, {
    maxLength: 5000,
    allowHtml: false,
    trimWhitespace: true,
    removeControlChars: true,
  }) as string;

  if (!sanitized || sanitized.length === 0) {
    throw new Error("Message content cannot be empty after sanitization");
  }
  if (sanitized.length < 1) {
    throw new Error("Message content is too short");
  }
  if (sanitized.length > 5000) {
    throw new Error("Message content is too long (max 5000 characters)");
  }

  return sanitized;
};

/**
 * Validate and sanitize user ID
 */
export const sanitizeUserId = (userId: unknown): string => {
  if (!userId) {
    throw new Error("User ID is required");
  }
  if (typeof userId !== "string") {
    throw new Error("User ID must be a string");
  }

  const sanitized = sanitizeString(userId, {
    maxLength: 100,
    allowHtml: false,
    trimWhitespace: true,
    removeControlChars: true,
  }) as string;

  if (!validator.isUUID(sanitized, 4) && !validator.isAlphanumeric(sanitized, "en-US", { ignore: "-_" })) {
    throw new Error("Invalid user ID format");
  }

  return sanitized;
};

/**
 * Validate and sanitize conversation ID
 */
export const sanitizeConversationId = (conversationId: unknown): string => {
  if (!conversationId) {
    throw new Error("Conversation ID is required");
  }
  if (typeof conversationId !== "string") {
    throw new Error("Conversation ID must be a string");
  }

  const sanitized = sanitizeString(conversationId, {
    maxLength: 100,
    allowHtml: false,
    trimWhitespace: true,
    removeControlChars: true,
  }) as string;

  if (!validator.isUUID(sanitized, 4) && !validator.isAlphanumeric(sanitized, "en-US", { ignore: "-_" })) {
    throw new Error("Invalid conversation ID format");
  }

  return sanitized;
};

/**
 * Validate and sanitize message ID
 */
export const sanitizeMessageId = (messageId: unknown): string => {
  if (!messageId) {
    throw new Error("Message ID is required");
  }
  if (typeof messageId !== "string") {
    throw new Error("Message ID must be a string");
  }

  const sanitized = sanitizeString(messageId, {
    maxLength: 100,
    allowHtml: false,
    trimWhitespace: true,
    removeControlChars: true,
  }) as string;

  if (!validator.isUUID(sanitized, 4) && !validator.isAlphanumeric(sanitized, "en-US", { ignore: "-_" })) {
    throw new Error("Invalid message ID format");
  }

  return sanitized;
};

/**
 * Validate and sanitize message type
 */
export const sanitizeMessageType = (type: unknown): "text" | "file" | "system" => {
  const allowedTypes = ["text", "file", "system"] as const;

  if (!type) {
    return "text";
  }
  if (typeof type !== "string") {
    throw new Error("Message type must be a string");
  }

  const sanitized = (sanitizeString(type, {
    maxLength: 20,
    allowHtml: false,
    trimWhitespace: true,
    removeControlChars: true,
  }) as string).toLowerCase();

  if ((allowedTypes as readonly string[]).includes(sanitized)) {
    return sanitized as any;
  }
  if (["image", "audio", "video"].includes(sanitized)) {
    return "file";
  }

  throw new Error(`Invalid message type. Allowed types: ${allowedTypes.join(", ")}`);
};

/**
 * Validate pagination parameters
 */
export const sanitizePaginationParams = (page: unknown, limit: unknown): { page: number; limit: number } => {
  let sanitizedPage = 1;
  let sanitizedLimit = 20;

  if (page !== undefined && page !== null) {
    const pageNum = parseInt(String(page), 10);
    if (isNaN(pageNum) || pageNum < 1) {
      throw new Error("Page must be a positive integer");
    }
    if (pageNum > 10000) {
      throw new Error("Page number is too large (max 10000)");
    }
    sanitizedPage = pageNum;
  }

  if (limit !== undefined && limit !== null) {
    const limitNum = parseInt(String(limit), 10);
    if (isNaN(limitNum) || limitNum < 1) {
      throw new Error("Limit must be a positive integer");
    }
    if (limitNum > 100) {
      throw new Error("Limit is too large (max 100)");
    }
    sanitizedLimit = limitNum;
  }

  return { page: sanitizedPage, limit: sanitizedLimit };
};

/**
 * Validate search query
 */
export const sanitizeSearchQuery = (query: unknown): string => {
  if (!query || typeof query !== "string") {
    throw new Error("Search query must be a non-empty string");
  }

  const sanitized = sanitizeString(query, {
    maxLength: 200,
    allowHtml: false,
    trimWhitespace: true,
    removeControlChars: true,
  }) as string;

  if (sanitized.length < 2) {
    throw new Error("Search query must be at least 2 characters long");
  }
  if (sanitized.length > 200) {
    throw new Error("Search query is too long (max 200 characters)");
  }

  return sanitized;
};

/**
 * Validate array of message IDs
 */
export const sanitizeMessageIds = (messageIds: unknown[]): string[] => {
  if (!Array.isArray(messageIds)) {
    throw new Error("Message IDs must be an array");
  }
  if (messageIds.length === 0) {
    throw new Error("Message IDs array cannot be empty");
  }
  if (messageIds.length > 100) {
    throw new Error("Too many message IDs (max 100)");
  }

  const sanitized = messageIds.map((id, index) => {
    try {
      return sanitizeUserId(id);
    } catch (error: any) {
      throw new Error(`Invalid message ID at index ${index}: ${error.message}`);
    }
  });

  const uniqueIds = new Set(sanitized);
  if (uniqueIds.size !== sanitized.length) {
    throw new Error("Duplicate message IDs are not allowed");
  }

  return sanitized as string[];
};

/**
 * Comprehensive input validation for send message endpoint
 */
export const validateSendMessageInput = (data: AnyRecord): AnyRecord => {
  const errors: string[] = [];
  const sanitized: AnyRecord = {};

  try {
    if (data.recipientId) {
      sanitized.recipientId = sanitizeUserId(data.recipientId);
    }
  } catch (error: any) {
    errors.push(`recipientId: ${error.message}`);
  }

  try {
    sanitized.content = sanitizeMessageContent(data.content);
  } catch (error: any) {
    errors.push(`content: ${error.message}`);
  }

  try {
    sanitized.type = sanitizeMessageType(data.type);
  } catch (error: any) {
    errors.push(`type: ${error.message}`);
  }

  try {
    if (data.replyToId) {
      sanitized.replyToId = sanitizeUserId(data.replyToId);
    }
  } catch (error: any) {
    errors.push(`replyToId: ${error.message}`);
  }

  if (errors.length > 0) {
    const errorMessage = `Validation failed: ${errors.join(", ")}`;
    logger.warn("Input validation failed", { errors, originalData: data });
    throw new Error(errorMessage);
  }

  return sanitized;
};

/**
 * Rate limiting validation
 */
export const validateRateLimit = (
  userId: string,
  action: string,
  rateLimitStore: Map<string, { count: number; resetTime: number }>
): boolean => {
  const key = `${userId}:${action}`;
  const now = Date.now();
  const windowMs = 60000; // 1 minute
  const maxRequests: Record<string, number> = {
    send_message: 30,
    get_messages: 60,
    get_conversations: 20,
    mark_read: 100,
  };

  if (!rateLimitStore.has(key)) {
    rateLimitStore.set(key, { count: 1, resetTime: now + windowMs });
    return true;
  }

  const limit = rateLimitStore.get(key)!;

  if (now > limit.resetTime) {
    limit.count = 1;
    limit.resetTime = now + windowMs;
    return true;
  }

  if (limit.count >= (maxRequests[action] || 10)) {
    throw new Error(`Rate limit exceeded for ${action}. Try again later.`);
  }

  limit.count++;
  return true;
};

/**
 * Log security events
 */
export const logSecurityEvent = (event: string, userId: string, details: AnyRecord = {}) => {
  logger.warn("Security event detected", {
    event,
    userId,
    timestamp: new Date().toISOString(),
    ...details,
  });
};

