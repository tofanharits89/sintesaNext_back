const logger = require('../config/logger');
const ErrorHandlingService = require('../services/messaging/errorHandlingService');

/**
 * Messaging error middleware for Express routes
 * Handles errors from messaging-related API endpoints
 */
class MessagingErrorMiddleware {
  constructor() {
    this.errorHandler = new ErrorHandlingService();
  }

  /**
   * Express error middleware for messaging routes
   * @param {Error} err - Error object
   * @param {Object} req - Express request object
   * @param {Object} res - Express response object
   * @param {Function} next - Express next function
   */
  handleError(err, req, res, next) {
    // Skip if response already sent
    if (res.headersSent) {
      return next(err);
    }

    const context = `${req.method} ${req.path}`;
    const metadata = {
      userId: req.user?.id,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      requestId: req.id || req.headers['x-request-id']
    };

    const processedError = this.errorHandler.handleError(err, context, metadata);
    
    // Determine HTTP status code based on error type
    const statusCode = this.getHttpStatusCode(processedError.code);
    
    // Send error response
    res.status(statusCode).json({
      success: false,
      error: {
        code: processedError.code,
        message: processedError.message,
        timestamp: processedError.timestamp,
        errorId: processedError.errorId
      }
    });
  }

  /**
   * Async wrapper for route handlers
   * Automatically catches and forwards async errors
   * @param {Function} fn - Async route handler
   * @returns {Function} Wrapped route handler
   */
  asyncHandler(fn) {
    return (req, res, next) => {
      Promise.resolve(fn(req, res, next)).catch(next);
    };
  }

  /**
   * Validation middleware for messaging requests
   * @param {Object} validationRules - Validation rules object
   * @returns {Function} Express middleware function
   */
  validateRequest(validationRules) {
    return (req, res, next) => {
      try {
        const errors = [];

        // Validate conversation ID if required
        if (validationRules.conversationId) {
          const conversationId = req.params.conversationId || req.body.conversationId;
          const error = this.errorHandler.validateConversationId(conversationId);
          if (error) errors.push(error);
        }

        // Validate user ID if required
        if (validationRules.userId) {
          const userId = req.user?.id || req.body.userId;
          const error = this.errorHandler.validateUserId(userId);
          if (error) errors.push(error);
        }

        // Validate message content if required
        if (validationRules.messageContent) {
          const content = req.body.content;
          const maxLength = validationRules.maxContentLength || 5000;
          const error = this.errorHandler.validateMessageContent(content, maxLength);
          if (error) errors.push(error);
        }

        // Validate message IDs if required
        if (validationRules.messageIds) {
          const messageIds = req.body.messageIds;
          const error = this.errorHandler.validateMessageIds(messageIds);
          if (error) errors.push(error);
        }

        if (errors.length > 0) {
          const validationError = this.errorHandler.createError(
            this.errorHandler.errorCodes.VALIDATION_ERROR,
            'Request validation failed',
            { validationErrors: errors }
          );
          return next(validationError);
        }

        next();
      } catch (error) {
        next(error);
      }
    };
  }

  /**
   * Rate limiting middleware for messaging operations
   * @param {Object} options - Rate limiting options
   * @returns {Function} Express middleware function
   */
  rateLimitMiddleware(options = {}) {
    const {
      windowMs = 60000, // 1 minute
      maxRequests = 100,
      keyGenerator = (req) => req.user?.id || req.ip
    } = options;

    const requests = new Map();

    return (req, res, next) => {
      try {
        const key = keyGenerator(req);
        const now = Date.now();
        const windowStart = now - windowMs;

        // Clean old entries
        if (requests.has(key)) {
          const userRequests = requests.get(key).filter(time => time > windowStart);
          requests.set(key, userRequests);
        }

        const currentRequests = requests.get(key) || [];

        if (currentRequests.length >= maxRequests) {
          const rateLimitError = this.errorHandler.createError(
            this.errorHandler.errorCodes.RATE_LIMIT_EXCEEDED,
            `Rate limit exceeded. Maximum ${maxRequests} requests per ${windowMs / 1000} seconds.`,
            { 
              limit: maxRequests,
              windowMs,
              currentRequests: currentRequests.length
            }
          );
          return next(rateLimitError);
        }

        // Add current request
        currentRequests.push(now);
        requests.set(key, currentRequests);

        next();
      } catch (error) {
        next(error);
      }
    };
  }

  /**
   * Authentication middleware for messaging routes
   * @param {Object} options - Authentication options
   * @returns {Function} Express middleware function
   */
  requireAuth(options = {}) {
    return (req, res, next) => {
      try {
        if (!req.user || !req.user.id) {
          const authError = this.errorHandler.createError(
            this.errorHandler.errorCodes.UNAUTHORIZED_ACCESS,
            'Authentication required for this operation'
          );
          return next(authError);
        }

        // Check if user is active (if required)
        if (options.requireActive && !req.user.isActive) {
          const authError = this.errorHandler.createError(
            this.errorHandler.errorCodes.UNAUTHORIZED_ACCESS,
            'Account must be active to perform this operation'
          );
          return next(authError);
        }

        next();
      } catch (error) {
        next(error);
      }
    };
  }

  /**
   * Request logging middleware for messaging operations
   * @returns {Function} Express middleware function
   */
  logRequest() {
    return (req, res, next) => {
      const startTime = Date.now();
      
      // Log request
      logger.info('Messaging request started', {
        method: req.method,
        path: req.path,
        userId: req.user?.id,
        ip: req.ip,
        userAgent: req.get('User-Agent'),
        requestId: req.id || req.headers['x-request-id']
      });

      // Override res.json to log response
      const originalJson = res.json;
      res.json = function(data) {
        const duration = Date.now() - startTime;
        
        logger.info('Messaging request completed', {
          method: req.method,
          path: req.path,
          statusCode: res.statusCode,
          duration,
          success: data?.success,
          userId: req.user?.id,
          requestId: req.id || req.headers['x-request-id']
        });

        return originalJson.call(this, data);
      };

      next();
    };
  }

  /**
   * Get HTTP status code based on error code
   * @param {string} errorCode - Internal error code
   * @returns {number} HTTP status code
   */
  getHttpStatusCode(errorCode) {
    const statusMap = {
      [this.errorHandler.errorCodes.VALIDATION_ERROR]: 400,
      [this.errorHandler.errorCodes.CONVERSATION_NOT_FOUND]: 404,
      [this.errorHandler.errorCodes.PARTICIPANT_NOT_FOUND]: 404,
      [this.errorHandler.errorCodes.MESSAGE_NOT_FOUND]: 404,
      [this.errorHandler.errorCodes.UNAUTHORIZED_ACCESS]: 401,
      [this.errorHandler.errorCodes.DUPLICATE_MESSAGE]: 409,
      [this.errorHandler.errorCodes.RATE_LIMIT_EXCEEDED]: 429,
      [this.errorHandler.errorCodes.DATABASE_ERROR]: 500,
      [this.errorHandler.errorCodes.SOCKET_ERROR]: 500,
      [this.errorHandler.errorCodes.INTERNAL_ERROR]: 500
    };

    return statusMap[errorCode] || 500;
  }

  /**
   * Create middleware instance with bound methods
   * @returns {Object} Middleware methods
   */
  static create() {
    const instance = new MessagingErrorMiddleware();
    
    return {
      handleError: instance.handleError.bind(instance),
      asyncHandler: instance.asyncHandler.bind(instance),
      validateRequest: instance.validateRequest.bind(instance),
      rateLimitMiddleware: instance.rateLimitMiddleware.bind(instance),
      requireAuth: instance.requireAuth.bind(instance),
      logRequest: instance.logRequest.bind(instance)
    };
  }
}

module.exports = MessagingErrorMiddleware;