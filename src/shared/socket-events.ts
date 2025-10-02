/**
 * Standardized Socket Event Schema (TypeScript version)
 * This file defines all socket events and their payload structures
 * to ensure consistency between backend and frontend
 */

/**
 * Versioning for socket events.
 * Increment this when breaking changes to event contracts are introduced.
 */
export const SOCKET_EVENTS_VERSION = "1.0" as const;

// Event Name Constants
export const SOCKET_EVENTS = {
  // Version meta (useful for debugging and conditional handling)
  VERSION: SOCKET_EVENTS_VERSION,

  // Connection Events
  CONNECT: "connect",
  DISCONNECT: "disconnect",
  CONNECT_ERROR: "connect_error",
  ERROR: "error",

  // Health / Keepalive
  PING: "ping",
  PONG: "pong",

  // Handshake & Auth Events
  HANDSHAKE_REQUEST: "handshake:request",
  HANDSHAKE_RESPONSE: "handshake:response",
  SERVER_READY: "server:ready", // Race condition fix
  AUTH_REQUEST: "auth:request",
  AUTH_RESPONSE: "auth:response",
  AUTH_ERROR: "auth:error",
  SESSION_EXPIRED: "session:expired",
  SESSION_RECOVERED: "session:recovered",

  // Message Events
  MESSAGE_SEND: "message:send",
  MESSAGE_SENT: "message:sent",
  MESSAGE_NEW: "message:new",
  MESSAGE_RECEIVED: "message:received",
  MESSAGE_READ: "message:read",
  MESSAGE_OPENED: "message:opened",
  MESSAGE_DELETE: "message:delete",
  MESSAGE_DELETED: "message:deleted",
  MESSAGE_DELIVERED: "message:delivered",
  MESSAGE_DELIVERY_CONFIRM: "message:delivery:confirm",
  MESSAGE_ACK: "message:ack",
  MESSAGE_ERROR: "message:error",

  // Conversation Events
  CONVERSATION_JOIN: "conversation:join",
  CONVERSATION_JOINED: "conversation:joined",
  CONVERSATION_LEAVE: "conversation:leave",
  CONVERSATION_LEFT: "conversation:left",
  CONVERSATION_MESSAGES: "conversation:messages",
  CONVERSATION_CREATED: "conversation:created",
  CONVERSATION_ERROR: "conversation:error",
  CONVERSATIONS_GET: "conversations:get",
  CONVERSATIONS_LIST: "conversations:list",
  CONVERSATIONS_UPDATED: "conversations:updated",

  // Typing Events
  TYPING_START: "typing:start",
  TYPING_STOP: "typing:stop",
  TYPING_USER: "typing:user",
  TYPING_ERROR: "typing:error",

  // User / Presence Events
  USERS_GET_ONLINE: "users:get-online",
  USERS_ONLINE: "users:online",
  USER_LOGIN: "user:login",
  USER_ONLINE: "user:online",
  USER_OFFLINE: "user:offline",
  USERS_UPDATED: "users:updated",

  // Notification Events
  NOTIFICATION_CREATE: "notification:create",
  NOTIFICATION_CREATED: "notification:created",
  NOTIFICATION_ERROR: "notification:error",

  // Legacy aliases for backward compatibility with JS services
  NEW_MESSAGE_NOTIFICATION: "notification:new-message",
  USER_PRESENCE_CHANGED: "user:presence-changed",

  // Data Subscription Events
  DATA_SUBSCRIBE: "data:subscribe",
  DATA_SUBSCRIBED: "data:subscribed",
  DATA_UNSUBSCRIBE: "data:unsubscribe",
  DATA_UPDATE: "data:update",
} as const;

// Helper functions for creating standardized responses

/**
 * Create a standardized success response envelope.
 */
export function createStandardSuccessResponse<T = any>(data: T, message?: string) {
  return {
    success: true as const,
    data,
    message,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Create a standardized error response envelope.
 */
export function createStandardErrorResponse(error: string, type?: string, code?: string) {
  return {
    success: false as const,
    error,
    type,
    code,
    timestamp: new Date().toISOString(),
  };
}

// Legacy aliases for backward compatibility
export const createSuccessResponse = createStandardSuccessResponse;
export const createErrorResponse = createStandardErrorResponse;

// Utility functions

/**
 * Safely formats a time string with validation for messaging timestamps
 * Returns a fallback value for invalid dates
 */
export function formatRelativeTime(dateString?: string | null, fallback = "—") {
  if (!dateString) return fallback;
  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) {
      console.warn(`Invalid date string received: ${dateString}`);
      return fallback;
    }
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / (1000 * 60));
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays === 1) return "Yesterday";
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString();
  } catch (error) {
    console.error(`Error formatting relative time: ${dateString}`, error);
    return fallback;
  }
}

// Validation functions for backend use

export function validateMessageSend(payload: any) {
  return (
    payload &&
    typeof payload.recipientId === "string" &&
    typeof payload.content === "string" &&
    payload.content.trim().length > 0 &&
    payload.content.length <= 10000 &&
    (!payload.type || ["text", "image", "file", "audio", "video"].includes(payload.type)) &&
    (!payload.replyToId || typeof payload.replyToId === "string") &&
    (!payload.conversationId || typeof payload.conversationId === "string")
  );
}

export function validateMessageRead(payload: any) {
  return payload && typeof payload.messageId === "string" && typeof payload.conversationId === "string";
}

export function validateConversationJoin(payload: any) {
  return payload && typeof payload.conversationId === "string";
}

export function validateTypingStart(payload: any) {
  return (
    payload && (typeof payload.conversationId === "string" || typeof payload.recipientId === "string")
  );
}

export function validateTypingStop(payload: any) {
  return (
    payload && (typeof payload.conversationId === "string" || typeof payload.recipientId === "string")
  );
}

