export type PlainObject = Record<string, any>;

const getStandardTimestamp = () => new Date().toISOString();

const standardizeModelData = (modelData: any) => {
  if (!modelData) return null;
  const data: any = typeof modelData.toJSON === "function" ? modelData.toJSON() : modelData;
  const standardized: any = { ...data };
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

const createErrorResponse = (type: string, message: string, additionalData: PlainObject = {}) => {
  return {
    success: false,
    error: {
      type,
      message,
      timestamp: getStandardTimestamp(),
      ...additionalData,
    },
    timestamp: getStandardTimestamp(),
  } as any;
};

const createSuccessResponse = (data: PlainObject = {}, message: string | null = null) => {
  const response: any = { success: true, timestamp: getStandardTimestamp() };
  if (message) response.message = message;
  if (data && Object.keys(data).length > 0) response.data = data;
  return response;
};

const createPaginatedResponse = (
  items: any[],
  totalCount: number,
  page: number,
  limit: number,
  additionalData: PlainObject = {},
) => {
  const offset = (page - 1) * limit;
  return createSuccessResponse({
    [additionalData.itemsKey || "items"]: items,
    totalCount,
    page: parseInt(String(page), 10),
    limit: parseInt(String(limit), 10),
    hasMore: offset + parseInt(String(limit), 10) < totalCount,
    ...additionalData,
  });
};

const createMessageResponse = (message: any, additionalData: PlainObject = {}) => {
  const standardizedMessage = standardizeModelData(message);
  return createSuccessResponse({ message: standardizedMessage, ...additionalData });
};

const createConversationResponse = (conversation: any, additionalData: PlainObject = {}) => {
  const standardizedConversation = standardizeModelData(conversation);
  return createSuccessResponse({ conversation: standardizedConversation, ...additionalData });
};

const createConversationsResponse = (
  conversations: any[],
  totalCount: number,
  page: number,
  limit: number,
  additionalData: PlainObject = {},
) => {
  const standardizedConversations = conversations.map((conv) => standardizeModelData(conv));
  return createPaginatedResponse(standardizedConversations, totalCount, page, limit, {
    itemsKey: "conversations",
    ...additionalData,
  });
};

const createMessagesResponse = (messages: any[], totalCount: number, page: number, limit: number, additionalData: PlainObject = {}) => {
  const standardizedMessages = messages.map((msg) => standardizeModelData(msg));
  return createPaginatedResponse(standardizedMessages, totalCount, page, limit, {
    itemsKey: "messages",
    ...additionalData,
  });
};

const sendSuccessResponse = (res: any, data: PlainObject = {}, message: string | null = null, statusCode = 200) => {
  const response = createSuccessResponse(data, message);
  return res.status(statusCode).json(response);
};

const sendErrorResponse = (res: any, type: string, message: string, statusCode = 500, additionalData: PlainObject = {}) => {
  const response = createErrorResponse(type, message, additionalData);
  return res.status(statusCode).json(response);
};

const sendPaginatedResponse = (
  res: any,
  items: any[],
  totalCount: number,
  page: number,
  limit: number,
  additionalData: PlainObject = {},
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

