export interface GetConversationsQuery {
  limit?: number;
  cursor?: string;
}

export interface SendMessageRequest {
  recipientId?: string;
  content: string;
  conversationId?: string;
  clientTimestamp?: string | number;
  messageHash?: string;
  tempId?: string;
}

export interface MarkAsReadRequest {
  messageIds: string[];
}

export interface PaginationResult {
  conversations: ConversationDto[];
  nextCursor: string | null;
}

export interface ConversationDto {
  id: string;
  lastMessageAt: string;
  updatedAt: string;
  otherParticipant: UserDto | null;
  lastMessage: MessageDto | null;
  unreadCount: number;
}

export interface UserDto {
  id: string;
  username: string;
  name: string;
  role: string;
}

export interface MessageDto {
  id: string;
  content: string;
  timestamp: string;
  sender: UserDto;
  senderType: string;
  isRead?: boolean;
  readAt?: string;
  isDelivered?: boolean;
  deliveredAt?: string;
}

export interface ParticipantRow {
  conversation_id: string;
  user_id: string;
}

export interface ConversationRow {
  id: string;
  last_message_at: string;
  updated_at: string;
}

export interface UnreadCountResult {
  total: number;
  byConversation: Record<string, number>;
}