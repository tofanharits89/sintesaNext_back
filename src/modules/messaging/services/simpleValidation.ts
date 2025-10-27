/**
 * Simple validation utilities
 * Replaces over-engineered ErrorHandlingService with standard Error objects
 */

export function validateMessageContent(content: string, maxLength = 5000): void {
  if (!content || typeof content !== "string") {
    throw new Error("Message content is required and must be a string");
  }

  if (content.trim().length === 0) {
    throw new Error("Message content cannot be empty");
  }

  if (content.length > maxLength) {
    throw new Error(`Message content exceeds maximum length of ${maxLength} characters`);
  }
}

export function validateConversationId(conversationId: string): void {
  if (!conversationId || typeof conversationId !== "string" || conversationId.trim().length === 0) {
    throw new Error("Valid conversation ID is required");
  }

  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(conversationId)) {
    throw new Error("Valid conversation ID format is required");
  }
}

export function validateUserId(userId: string): void {
  if (!userId || typeof userId !== "string" || userId.trim().length === 0) {
    throw new Error("Valid user ID is required");
  }

  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(userId)) {
    throw new Error("Valid user ID format is required");
  }
}

export function validateMessageIds(messageIds: string[]): void {
  if (!Array.isArray(messageIds) || messageIds.length === 0) {
    throw new Error("Message IDs must be a non-empty array");
  }

  for (const id of messageIds) {
    if (!id || typeof id !== "string") {
      throw new Error("All message IDs must be non-empty strings");
    }
  }
}

export function handleDatabaseError(error: any, operation: string): void {
  throw new Error(`Database operation '${operation}' failed: ${error.message || 'Unknown error'}`);
}

export function createValidationError(message: string): Error {
  return new Error(message);
}
