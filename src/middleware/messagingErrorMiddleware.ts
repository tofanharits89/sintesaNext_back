import { Request, Response, NextFunction } from 'express';
import logger from '../config/logger.js';
import ErrorHandlingService from '../modules/messaging/services/errorHandlingService.js';

// Types
interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    isActive?: boolean;
  };
  id?: string;
}

interface ValidationRules {
  conversationId?: boolean;
  userId?: boolean;
  messageContent?: boolean;
  messageIds?: boolean;
  maxContentLength?: number;
}

interface RateLimitOptions {
  windowMs?: number;
  maxRequests?: number;
  keyGenerator?: (req: AuthenticatedRequest) => string;
}

interface AuthOptions {
  requireActive?: boolean;
}

interface ProcessedError {
  code: string;
  message: string;
  timestamp: string;
  errorId?: string;
}

type AsyncRouteHandler = (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<any>;
type RouteHandler = (req: AuthenticatedRequest, res: Response, next: NextFunction) => void;

/**
 * Messaging error middleware for Express routes
 * Handles errors from messaging-related API endpoints
 */
class MessagingErrorMiddleware {
  private errorHandler: ErrorHandlingService;

  constructor() {
    this.errorHandler = new ErrorHandlingService();
  }

  /**
   * Express error middleware for messaging routes
   * @param err - Error object
   * @param req - Express request object
   * @param res - Express response object
   * @param next - Express next function
   */
  handleError(err: Error, req: AuthenticatedRequest, res: Response, next: NextFunction): void | Response {
    // Skip if response already sent
    if (res.headersSent) {
      return next(err);
    }

    const context = `${req.method} ${req.path}`;
    const metadata = {
      userId: req.user?.id,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      requestId: req.id || req.headers['x-request-id'] as string,
    };

    const processedError: ProcessedError = this.errorHandler.handleError(err, context, metadata);

    // Determine HTTP status code based on error type
    const statusCode = this.getHttpStatusCode(processedError.code);

    // Send error response
    return res.status(statusCode).json({
      success: false,
      error: {
        code: processedError.code,
        message: processedError.message,
        timestamp: processedError.timestamp,
        errorId: processedError.errorId,
      },
    });
  }

  /**
   * Async wrapper for route handlers
   * Automatically catches and forwards async errors
   * @param fn - Async route handler
   * @returns Wrapped route handler
   */
  asyncHandler(fn: AsyncRouteHandler): RouteHandler {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      Promise.resolve(fn(req, res, next)).catch(next);
    };
  }

  /**
   * Validation middleware for messaging requests
   * @param validationRules - Validation rules object
   * @returns Express middleware function
   */
  validateRequest(validationRules: ValidationRules): RouteHandler {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      try {
        const errors: any[] = [];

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
            { validationErrors: errors },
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
   * @param options - Rate limiting options
   * @returns Express middleware function
   */
  rateLimitMiddleware(options: RateLimitOptions = {}): RouteHandler {
    const {
      windowMs = 60000, // 1 minute
      maxRequests = 100,
      keyGenerator = (req: AuthenticatedRequest) => req.user?.id || req.ip || 'anonymous',
    } = options;

    const requests = new Map<string, number[]>();

    return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      try {
        const key = keyGenerator(req);
        const now = Date.now();
        const windowStart = now - windowMs;

        // Clean old entries
        if (requests.has(key)) {
          const userRequests = requests.get(key)!.filter((time) => time > windowStart);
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
              currentRequests: currentRequests.length,
            },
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
   * @param options - Authentication options
   * @returns Express middleware function
   */
  requireAuth(options: AuthOptions = {}): RouteHandler {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      try {
        if (!req.user || !req.user.id) {
          const authError = this.errorHandler.createError(
            this.errorHandler.errorCodes.UNAUTHORIZED_ACCESS,
            'Authentication required for this operation',
          );
          return next(authError);
        }

        // Check if user is active (if required)
        if (options.requireActive && !req.user.isActive) {
          const authError = this.errorHandler.createError(
            this.errorHandler.errorCodes.UNAUTHORIZED_ACCESS,
            'Account must be active to perform this operation',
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
   * @returns Express middleware function
   */
  logRequest(): RouteHandler {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      const startTime = Date.now();

      // Log request
      logger.info('Messaging request started', {
        method: req.method,
        path: req.path,
        userId: req.user?.id,
        ip: req.ip,
        userAgent: req.get('User-Agent'),
        requestId: req.id || req.headers['x-request-id'] as string,
      });

      // Override res.json to log response
      const originalJson = res.json;
      res.json = function (data: any) {
        const duration = Date.now() - startTime;

        logger.info('Messaging request completed', {
          method: req.method,
          path: req.path,
          statusCode: res.statusCode,
          duration,
          success: data?.success,
          userId: req.user?.id,
          requestId: req.id || req.headers['x-request-id'] as string,
        });

        return originalJson.call(this, data);
      };

      next();
    };
  }

  /**
   * Get HTTP status code based on error code
   * @param errorCode - Internal error code
   * @returns HTTP status code
   */
  private getHttpStatusCode(errorCode: string): number {
    const statusMap: Record<string, number> = {
      [this.errorHandler.errorCodes.VALIDATION_ERROR]: 400,
      [this.errorHandler.errorCodes.CONVERSATION_NOT_FOUND]: 404,
      [this.errorHandler.errorCodes.PARTICIPANT_NOT_FOUND]: 404,
      [this.errorHandler.errorCodes.MESSAGE_NOT_FOUND]: 404,
      [this.errorHandler.errorCodes.UNAUTHORIZED_ACCESS]: 401,
      [this.errorHandler.errorCodes.DUPLICATE_MESSAGE]: 409,
      [this.errorHandler.errorCodes.RATE_LIMIT_EXCEEDED]: 429,
      [this.errorHandler.errorCodes.DATABASE_ERROR]: 500,
      [this.errorHandler.errorCodes.SOCKET_ERROR]: 500,
      [this.errorHandler.errorCodes.INTERNAL_ERROR]: 500,
    };

    return statusMap[errorCode] || 500;
  }

  /**
   * Create middleware instance with bound methods
   * @returns Middleware methods
   */
  static create() {
    const instance = new MessagingErrorMiddleware();

    return {
      handleError: instance.handleError.bind(instance),
      asyncHandler: instance.asyncHandler.bind(instance),
      validateRequest: instance.validateRequest.bind(instance),
      rateLimitMiddleware: instance.rateLimitMiddleware.bind(instance),
      requireAuth: instance.requireAuth.bind(instance),
      logRequest: instance.logRequest.bind(instance),
    };
  }
}

export default MessagingErrorMiddleware;