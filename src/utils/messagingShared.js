// Shared helpers for messaging domain: status JSON parsing and DTO builders

/**
 * Safely parse a JSON-like field that may be stored as an object, JSON string,
 * or double-encoded JSON string (e.g., '"{\"key\":\"value\"}"').
 * Returns a plain object; falls back to {} on any error.
 */
export function parseStatusField(raw) {
  try {
    if (raw == null) return {};
    if (typeof raw === "object") return raw;
    if (typeof raw === "string") {
      let parsed = JSON.parse(raw);
      if (typeof parsed === "string") {
        try {
          parsed = JSON.parse(parsed);
        } catch {}
      }
      return typeof parsed === "object" && parsed !== null ? parsed : {};
    }
    return {};
  } catch (e) {
    // Avoid importing logger here to keep this module side-effect free
    return {};
  }
}

/**
 * Build a consistent conversation DTO used by both REST and Socket.
 * - Ensures aligned field names: id, otherParticipant, lastMessage, lastMessageAt, updatedAt, unread_count
 * - lastMessage fields: id, content, timestamp, sender
 */
export function buildConversationDto({
  conversationId,
  otherParticipant,
  lastMessage, // { id, content, created_at, sender } OR null
  updatedAt,
  lastMessageAt,
  unreadCount = 0,
}) {
  const normalizedLast = lastMessage
    ? {
        id: lastMessage.id,
        content: lastMessage.content,
        timestamp: lastMessage.created_at, // normalize to created_at for consistency
        sender: lastMessage.sender || null,
      }
    : null;

  return {
    id: conversationId,
    otherParticipant: otherParticipant || null,
    lastMessage: normalizedLast,
    lastMessageAt: lastMessageAt || null,
    updatedAt: updatedAt || null,
    unread_count: unreadCount || 0,
  };
}

/**
 * Build a normalized last-message object from a SQL join row
 * Expected row fields: conv_id, msg_id, msg_content, msg_created_at,
 * optional sender fields: sender_id, sender_username, sender_name
 */
export function buildLastMessageFromRow(row) {
  if (!row || !row.msg_id) return null;
  return {
    id: row.msg_id,
    content: row.msg_content,
    created_at: row.msg_created_at,
    sender: row.sender_id
      ? {
          id: row.sender_id,
          username: row.sender_username,
          name: row.sender_name,
        }
      : null,
  };
}

/**
 * Role helper used by both REST and Socket to keep admin detection consistent.
 */
export function isAdmin(role) {
  return role === "admin" || role === "super_admin" || role === "co_admin";
}

/**
 * Messaging policy helper:
 * - Regular users ("lainnya") can only message admin roles
 * - Admin roles can message anyone
 */
export function canMessageRole(senderRole, recipientRole) {
  if (!senderRole) return false;
  if (isAdmin(senderRole)) return true;
  // non-admins must only message admins
  return isAdmin(recipientRole);
}
