/**
 * Authentication Fallback Mechanisms
 *
 * Provides fallback authentication strategies and detailed error reporting
 * for robust authentication handling in various scenarios.
 */

import {
  verifyAccessToken as validateToken,
  JWT_ERROR_TYPES as TOKEN_ERROR_TYPES,
} from "./jwt.js";
import { generateAccessToken } from "./jwt.js";

/**
 * Enhanced logging for authentication fallback
 */
const authLog = {
  info: (msg, data) => {
    if (process.env.NODE_ENV === "development") {
      console.log(
        `🔐 [AUTH-FALLBACK] ${msg}`,
        data ? JSON.stringify(data, null, 2) : ""
      );
    }
  },
  warn: (msg, data) => {
    console.log(
      `⚠️  [AUTH-FALLBACK] ${msg}`,
      data ? JSON.stringify(data, null, 2) : ""
    );
  },
  error: (msg, data) => {
    console.log(
      `❌ [AUTH-FALLBACK] ${msg}`,
      data ? JSON.stringify(data, null, 2) : ""
    );
  },
  success: (msg, data) => {
    if (process.env.NODE_ENV === "development") {
      console.log(
        `✅ [AUTH-FALLBACK] ${msg}`,
        data ? JSON.stringify(data, null, 2) : ""
      );
    }
  },
};

/**
 * Authentication error categories for detailed reporting
 */
export const AUTH_ERROR_CATEGORIES = {
  TOKEN_ISSUES: "TOKEN_ISSUES",
  NETWORK_ISSUES: "NETWORK_ISSUES",
  SERVER_ISSUES: "SERVER_ISSUES",
  USER_ISSUES: "USER_ISSUES",
  CONFIGURATION_ISSUES: "CONFIGURATION_ISSUES",
};

/**
 * Detailed authentication error class
 */
export class AuthenticationError extends Error {
  constructor(category, type, message, details = {}) {
    super(message);
    this.name = "AuthenticationError";
    this.category = category;
    this.type = type;
    this.details = details;
    this.timestamp = new Date().toISOString();
    this.recoverable = this.isRecoverable();
    this.suggestions = this.getSuggestions();
  }

  isRecoverable() {
    const recoverableTypes = [
      TOKEN_ERROR_TYPES.EXPIRED,
      TOKEN_ERROR_TYPES.MISSING_TOKEN,
      "NETWORK_TIMEOUT",
      "TEMPORARY_SERVER_ERROR",
    ];
    return recoverableTypes.includes(this.type);
  }

  getSuggestions() {
    const suggestions = {
      [TOKEN_ERROR_TYPES.EXPIRED]: [
        "Refresh the token",
        "Re-authenticate the user",
      ],
      [TOKEN_ERROR_TYPES.MISSING_TOKEN]: [
        "Check token storage",
        "Redirect to login",
      ],
      [TOKEN_ERROR_TYPES.INVALID_SIGNATURE]: [
        "Check JWT secret configuration",
        "Re-authenticate",
      ],
      [TOKEN_ERROR_TYPES.INVALID_ISSUER]: ["Verify JWT issuer configuration"],
      [TOKEN_ERROR_TYPES.INVALID_AUDIENCE]: [
        "Verify JWT audience configuration",
      ],
      NETWORK_TIMEOUT: ["Retry the request", "Check network connectivity"],
      TEMPORARY_SERVER_ERROR: ["Retry after delay", "Check server status"],
    };
    return suggestions[this.type] || ["Contact support", "Try again later"];
  }
}

/**
 * Authentication strategy interface
 */
class AuthStrategy {
  constructor(name, priority = 0) {
    this.name = name;
    this.priority = priority;
  }

  async authenticate(request, context = {}) {
    throw new Error("authenticate method must be implemented");
  }

  canHandle(request, context = {}) {
    return true;
  }
}

/**
 * Primary JWT token authentication strategy
 */
class JWTAuthStrategy extends AuthStrategy {
  constructor() {
    super("JWT", 100); // Highest priority
  }

  canHandle(request, context = {}) {
    return !!(
      request.headers?.authorization ||
      request.cookies?.accessToken ||
      request.query?.token
    );
  }

  async authenticate(request, context = {}) {
    authLog.info("Attempting JWT authentication", {
      hasAuthHeader: !!request.headers?.authorization,
      hasCookie: !!request.cookies?.accessToken,
      hasQueryToken: !!request.query?.token,
    });

    try {
      const authHeader = request.headers?.authorization;
      const cookieToken = request.cookies?.accessToken;
      const token = authHeader?.startsWith("Bearer ")
        ? authHeader.substring(7)
        : cookieToken;
      const result = await validateToken(token);

      if (result.valid) {
        authLog.success("JWT authentication successful", {
          userId: result.user.id,
          username: result.user.username,
          source: authHeader ? "header" : cookieToken ? "cookie" : null,
        });

        return {
          success: true,
          user: result.user,
          token: token,
          source: authHeader ? "header" : cookieToken ? "cookie" : null,
          strategy: this.name,
        };
      } else {
        throw new AuthenticationError(
          AUTH_ERROR_CATEGORIES.TOKEN_ISSUES,
          result.type,
          result.error,
          { source: result.source, details: result.details }
        );
      }
    } catch (error) {
      if (error instanceof AuthenticationError) {
        throw error;
      }

      throw new AuthenticationError(
        AUTH_ERROR_CATEGORIES.TOKEN_ISSUES,
        TOKEN_ERROR_TYPES.VERIFICATION_FAILED,
        `JWT authentication failed: ${error.message}`,
        { originalError: error.message }
      );
    }
  }
}

/**
 * Guest/Anonymous authentication strategy
 */
class GuestAuthStrategy extends AuthStrategy {
  constructor() {
    super("Guest", 10); // Low priority
  }

  canHandle(request, context = {}) {
    return context.allowGuest === true;
  }

  async authenticate(request, context = {}) {
    authLog.info("Using guest authentication");

    const guestUser = {
      id: "guest",
      username: "guest",
      role: "guest",
      permissions: context.guestPermissions || ["read"],
    };

    return {
      success: true,
      user: guestUser,
      token: null,
      source: "guest",
      strategy: this.name,
    };
  }
}

/**
 * API Key authentication strategy (fallback for service-to-service)
 */
class ApiKeyAuthStrategy extends AuthStrategy {
  constructor() {
    super("ApiKey", 50); // Medium priority
  }

  canHandle(request, context = {}) {
    return !!(request.headers?.["x-api-key"] && context.allowApiKey);
  }

  async authenticate(request, context = {}) {
    const apiKey = request.headers["x-api-key"];
    const validApiKeys =
      context.validApiKeys || process.env.VALID_API_KEYS?.split(",") || [];

    authLog.info("Attempting API key authentication", {
      hasApiKey: !!apiKey,
      validKeysCount: validApiKeys.length,
    });

    if (!validApiKeys.includes(apiKey)) {
      throw new AuthenticationError(
        AUTH_ERROR_CATEGORIES.TOKEN_ISSUES,
        "INVALID_API_KEY",
        "Invalid or missing API key",
        { providedKey: apiKey ? "present" : "missing" }
      );
    }

    const serviceUser = {
      id: "service",
      username: "service",
      role: "service",
      permissions: context.servicePermissions || ["read", "write"],
    };

    authLog.success("API key authentication successful");

    return {
      success: true,
      user: serviceUser,
      token: apiKey,
      source: "api-key",
      strategy: this.name,
    };
  }
}

/**
 * Authentication manager with fallback strategies
 */
export class AuthenticationManager {
  constructor() {
    this.strategies = [
      new JWTAuthStrategy(),
      new ApiKeyAuthStrategy(),
      new GuestAuthStrategy(),
    ];

    // Sort strategies by priority (highest first)
    this.strategies.sort((a, b) => b.priority - a.priority);
  }

  addStrategy(strategy) {
    this.strategies.push(strategy);
    this.strategies.sort((a, b) => b.priority - a.priority);
  }

  removeStrategy(name) {
    this.strategies = this.strategies.filter((s) => s.name !== name);
  }

  async authenticate(request, context = {}) {
    const startTime = Date.now();
    const errors = [];

    authLog.info("Starting authentication with fallback strategies", {
      strategiesCount: this.strategies.length,
      context: {
        allowGuest: context.allowGuest,
        allowApiKey: context.allowApiKey,
        requiredClaims: context.requiredClaims,
      },
    });

    for (const strategy of this.strategies) {
      if (!strategy.canHandle(request, context)) {
        authLog.info(`Strategy ${strategy.name} cannot handle this request`);
        continue;
      }

      try {
        authLog.info(`Trying authentication strategy: ${strategy.name}`);
        const result = await strategy.authenticate(request, context);

        if (result.success) {
          const duration = Date.now() - startTime;
          authLog.success("Authentication successful", {
            strategy: strategy.name,
            userId: result.user.id,
            duration: `${duration}ms`,
          });

          return {
            ...result,
            duration,
            attemptedStrategies: errors.length + 1,
            errors: errors.length > 0 ? errors : undefined,
          };
        }
      } catch (error) {
        authLog.warn(`Strategy ${strategy.name} failed`, {
          error: error.message,
          type: error.type,
          category: error.category,
        });

        errors.push({
          strategy: strategy.name,
          error: error.message,
          type: error.type,
          category: error.category,
          recoverable: error.recoverable,
          suggestions: error.suggestions,
        });
      }
    }

    // All strategies failed
    const duration = Date.now() - startTime;
    authLog.error("All authentication strategies failed", {
      attemptedStrategies: errors.length,
      duration: `${duration}ms`,
      errors,
    });

    throw new AuthenticationError(
      AUTH_ERROR_CATEGORIES.USER_ISSUES,
      "AUTHENTICATION_FAILED",
      "Authentication failed with all available strategies",
      {
        attemptedStrategies: errors.length,
        duration,
        errors,
        suggestions: this.getFailureSuggestions(errors),
      }
    );
  }

  getFailureSuggestions(errors) {
    const suggestions = new Set();

    for (const error of errors) {
      if (error.suggestions) {
        error.suggestions.forEach((s) => suggestions.add(s));
      }
    }

    // Add general suggestions
    suggestions.add("Check authentication configuration");
    suggestions.add("Verify request headers and cookies");

    return Array.from(suggestions);
  }

  async authenticateWithRetry(request, context = {}, maxRetries = 2) {
    let lastError;

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      try {
        authLog.info(`Authentication attempt ${attempt}/${maxRetries + 1}`);
        return await this.authenticate(request, context);
      } catch (error) {
        lastError = error;

        if (attempt <= maxRetries && error.recoverable) {
          const delay = Math.min(1000 * Math.pow(2, attempt - 1), 5000); // Exponential backoff
          authLog.warn(
            `Authentication attempt ${attempt} failed, retrying in ${delay}ms`,
            {
              error: error.message,
              recoverable: error.recoverable,
            }
          );

          await new Promise((resolve) => setTimeout(resolve, delay));
        } else {
          break;
        }
      }
    }

    throw lastError;
  }
}

/**
 * Express middleware factory for authentication with fallback
 */
export function createAuthMiddleware(options = {}) {
  const authManager = new AuthenticationManager();

  return async (req, res, next) => {
    try {
      const result = await authManager.authenticate(req, {
        allowGuest: options.allowGuest,
        allowApiKey: options.allowApiKey,
        requiredClaims: options.requiredClaims,
        guestPermissions: options.guestPermissions,
        servicePermissions: options.servicePermissions,
        validApiKeys: options.validApiKeys,
      });

      // Attach authentication result to request
      req.auth = result;
      req.user = result.user;

      next();
    } catch (error) {
      authLog.error("Authentication middleware failed", {
        path: req.path,
        method: req.method,
        error: error.message,
        category: error.category,
        type: error.type,
      });

      // Send detailed error response
      res.status(401).json({
        error: "Authentication failed",
        message: error.message,
        category: error.category,
        type: error.type,
        suggestions: error.suggestions,
        details:
          process.env.NODE_ENV === "development" ? error.details : undefined,
        timestamp: error.timestamp,
      });
    }
  };
}

/**
 * Socket.IO authentication middleware with fallback
 */
export function createSocketAuthMiddleware(options = {}) {
  const authManager = new AuthenticationManager();

  return async (socket, next) => {
    try {
      // Convert socket handshake to request-like object
      const request = {
        headers: socket.handshake.headers,
        cookies: socket.handshake.auth.cookies || {},
        query: socket.handshake.query,
      };

      const result = await authManager.authenticate(request, {
        allowGuest: options.allowGuest,
        allowApiKey: options.allowApiKey,
        requiredClaims: options.requiredClaims,
      });

      // Attach authentication result to socket
      socket.auth = result;
      socket.user = result.user;

      authLog.success("Socket authentication successful", {
        socketId: socket.id,
        userId: result.user.id,
        strategy: result.strategy,
      });

      next();
    } catch (error) {
      authLog.error("Socket authentication failed", {
        socketId: socket.id,
        error: error.message,
        category: error.category,
        type: error.type,
      });

      next(new Error(`Authentication failed: ${error.message}`));
    }
  };
}

// Default export
export default {
  AuthenticationManager,
  AuthenticationError,
  AUTH_ERROR_CATEGORIES,
  createAuthMiddleware,
  createSocketAuthMiddleware,
};
