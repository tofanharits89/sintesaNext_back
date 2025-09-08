/**
 * Shared response utilities for consistent API responses across REST and Socket.IO
 * This ensures standardized response formats between different communication channels
 */

/**
 * Standardized timestamp utility
 */
const getStandardTimestamp = () => new Date().toISOString();

/**
 * Standardized data structure converter for database models
 */
const standardizeModelData = (modelData) => {
  if (!modelData) return null;

  const data = typeof modelData.toJSON === "function" ? modelData.toJSON() : modelData;

  // Standardize timestamp fields to camelCase
  const standardized = { ...data };
  if (data.created_at) {
    standardized.createdAt = data.created_at;
    delete standardized.created_at;
  }
  if (data.updated_at) {
    standardized.updatedAt = data.updated_at;
    delete standardized.updated_at;
  }
  if (data.deleted_at) {
    standardized.deletedAt = data.deleted_at;
    delete standardized.deleted_at;
  }

  return standardized;
};

/**
 * Standardized error response format - consistent across REST and Socket.IO
 */
const createErrorResponse = (type, message, additionalData = {}) => {
  return {
    success: false,
    error: {
      type,
      message,
      timestamp: getStandardTimestamp(),
      ...additionalData,
    },
    timestamp: getStandardTimestamp(),
  };
};

/**
 * Standardized success response format - consistent across REST and Socket.IO
 */
const createSuccessResponse = (data = {}, message = null) => {
  const response = {
    success: true,
    timestamp: getStandardTimestamp(),
  };

  if (message) {
    response.message = message;
  }

  if (data && Object.keys(data).length > 0) {
    response.data = data;
  }

  return response;
};

/**
 * Standardized pagination response format - consistent across REST and Socket.IO
 */
const createPaginatedResponse = (items, totalCount, page, limit, additionalData = {}) => {
  const offset = (page - 1) * limit;
  return createSuccessResponse({
    [additionalData.itemsKey || "items"]: items,
    totalCount,
    page: parseInt(page),
    limit: parseInt(limit),
    hasMore: offset + parseInt(limit) < totalCount,
    ...additionalData,
  });
};

/**
 * Standardized message response format
 */
const createMessageResponse = (message, additionalData = {}) => {
  const standardizedMessage = standardizeModelData(message);
  return createSuccessResponse({
    message: standardizedMessage,
    ...additionalData,
  });
};

/**
 * Standardized conversation response format
 */
const createConversationResponse = (conversation, additionalData = {}) => {
  const standardizedConversation = standardizeModelData(conversation);
  return createSuccessResponse({
    conversation: standardizedConversation,
    ...additionalData,
  });
};

/**
 * Standardized conversations list response format
 */
const createConversationsResponse = (
  conversations,
  totalCount,
  page,
  limit,
  additionalData = {},
) => {
  const standardizedConversations = conversations.map((conv) => standardizeModelData(conv));
  return createPaginatedResponse(standardizedConversations, totalCount, page, limit, {
    itemsKey: "conversations",
    ...additionalData,
  });
};

/**
 * Standardized messages list response format
 */
const createMessagesResponse = (messages, totalCount, page, limit, additionalData = {}) => {
  const standardizedMessages = messages.map((msg) => standardizeModelData(msg));
  return createPaginatedResponse(standardizedMessages, totalCount, page, limit, {
    itemsKey: "messages",
    ...additionalData,
  });
};

/**
 * Express.js response helper for success responses
 */
const sendSuccessResponse = (res, data = {}, message = null, statusCode = 200) => {
  const response = createSuccessResponse(data, message);
  return res.status(statusCode).json(response);
};

/**
 * Express.js response helper for error responses
 */
const sendErrorResponse = (res, type, message, statusCode = 500, additionalData = {}) => {
  const response = createErrorResponse(type, message, additionalData);
  return res.status(statusCode).json(response);
};

/**
 * Express.js response helper for paginated responses
 */
const sendPaginatedResponse = (
  res,
  items,
  totalCount,
  page,
  limit,
  additionalData = {},
  statusCode = 200,
) => {
  const response = createPaginatedResponse(items, totalCount, page, limit, additionalData);
  return res.status(statusCode).json(response);
};

export {
  getStandardTimestamp,
  standardizeModelData,
  createErrorResponse,
  createSuccessResponse,
  createPaginatedResponse,
  createMessageResponse,
  createConversationResponse,
  createConversationsResponse,
  createMessagesResponse,
  sendSuccessResponse,
  sendErrorResponse,
  sendPaginatedResponse,
};
