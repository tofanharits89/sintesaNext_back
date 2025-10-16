// Shared helpers for messaging domain: status JSON parsing and DTO builders (TypeScript)

/** Safely parse a JSON-like field; falls back to {} on any error. */
export function parseStatusField(raw: unknown): Record<string, any> {
  try {
    if (raw == null) return {};
    if (typeof raw === "object") return raw as Record<string, any>;
    if (typeof raw === "string") {
      let parsed: any = JSON.parse(raw);
      if (typeof parsed === "string") {
        try {
          parsed = JSON.parse(parsed);
        } catch {}
      }
      return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, any>) : {};
    }
    return {};
  } catch {
    return {};
  }
}

/** Build a consistent conversation DTO used by both REST and Socket. */
export function buildConversationDto(args: {
  conversationId: string | number;
  otherParticipant?: any;
  lastMessage?: { id?: any; content?: any; created_at?: any; sender?: any } | null;
  updatedAt?: any;
  lastMessageAt?: any;
  unreadCount?: number;
}) {
  const {
    conversationId,
    otherParticipant,
    lastMessage,
    updatedAt,
    lastMessageAt,
    unreadCount = 0,
  } = args;
  const normalizedLast = lastMessage
    ? {
        id: (lastMessage as any).id,
        content: (lastMessage as any).content,
        timestamp: (lastMessage as any).timestamp || (lastMessage as any).created_at,
        created_at: (lastMessage as any).created_at,
        sender: (lastMessage as any).sender || null,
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

/** Build a normalized last-message object from a SQL join row */
export function buildLastMessageFromRow(row: any) {
  if (!row || !row.msg_id) return null;
  return {
    id: row.msg_id,
    content: row.msg_content,
    created_at: row.msg_created_at,
    timestamp: row.msg_created_at, // Add timestamp field for frontend compatibility
    senderType: row.msg_sender_type,
    sender: row.sender_id
      ? { id: row.sender_id, username: row.sender_username, name: row.sender_name }
      : null,
  };
}

/** Role helper to keep admin detection consistent. */
export function isAdmin(role?: string | null): boolean {
  return role === "admin" || role === "super_admin" || role === "co_admin";
}

/** Messaging policy helper. */
export function canMessageRole(senderRole?: string | null, recipientRole?: string | null): boolean {
  if (!senderRole) return false;
  if (isAdmin(senderRole)) return true;
  return isAdmin(recipientRole || undefined);
}
