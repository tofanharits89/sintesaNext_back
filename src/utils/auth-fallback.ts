import {
  verifyAccessToken as validateToken,
  JWT_ERROR_TYPES as TOKEN_ERROR_TYPES,
  generateAccessToken,
} from "./jwt.js";

const authLog = {
  info: (msg: string, data?: any) => {
    if (process.env.NODE_ENV === "development")
      console.log(`🔐 [AUTH-FALLBACK] ${msg}`, data ? JSON.stringify(data, null, 2) : "");
  },
  warn: (msg: string, data?: any) =>
    console.log(`⚠️  [AUTH-FALLBACK] ${msg}`, data ? JSON.stringify(data, null, 2) : ""),
  error: (msg: string, data?: any) =>
    console.log(`❌ [AUTH-FALLBACK] ${msg}`, data ? JSON.stringify(data, null, 2) : ""),
  success: (msg: string, data?: any) => {
    if (process.env.NODE_ENV === "development")
      console.log(`✅ [AUTH-FALLBACK] ${msg}`, data ? JSON.stringify(data, null, 2) : "");
  },
};

export const AUTH_ERROR_CATEGORIES = {
  TOKEN_ISSUES: "TOKEN_ISSUES",
  NETWORK_ISSUES: "NETWORK_ISSUES",
  SERVER_ISSUES: "SERVER_ISSUES",
  USER_ISSUES: "USER_ISSUES",
  CONFIGURATION_ISSUES: "CONFIGURATION_ISSUES",
  SYSTEM_ERROR: "SYSTEM_ERROR",
} as const;
export type AuthErrorCategory = (typeof AUTH_ERROR_CATEGORIES)[keyof typeof AUTH_ERROR_CATEGORIES];

export class AuthenticationError extends Error {
  category: AuthErrorCategory;
  type: string;
  details: any;
  timestamp: string;
  recoverable: boolean;
  suggestions: string[];
  constructor(
    category: AuthErrorCategory,
    type: string,
    message: string,
    detailsOrRecoverable: any = {},
    suggestions?: string[],
    metadata?: any,
  ) {
    super(message);
    this.name = "AuthenticationError";
    this.category = category;
    this.type = type;
    this.timestamp = new Date().toISOString();
    let details: any = {};
    let recoverableOverride: boolean | undefined;
    if (typeof detailsOrRecoverable === "boolean") {
      recoverableOverride = detailsOrRecoverable;
      details = metadata || {};
      this.suggestions = suggestions || [];
    } else {
      details = detailsOrRecoverable || {};
      this.suggestions = suggestions || [];
    }
    this.details = details;
    this.recoverable = recoverableOverride ?? this.isRecoverable();
    if (this.suggestions.length === 0) this.suggestions = this.getSuggestions();
  }
  isRecoverable() {
    const recoverableTypes = [
      TOKEN_ERROR_TYPES.EXPIRED,
      TOKEN_ERROR_TYPES.MISSING_TOKEN,
      "NETWORK_TIMEOUT",
      "TEMPORARY_SERVER_ERROR",
    ];
    return recoverableTypes.includes(this.type as any);
  }
  getSuggestions() {
    const s: Record<string, string[]> = {
      [TOKEN_ERROR_TYPES.EXPIRED]: ["Refresh the token", "Re-authenticate the user"],
      [TOKEN_ERROR_TYPES.MISSING_TOKEN]: ["Check token storage", "Redirect to login"],
      [TOKEN_ERROR_TYPES.INVALID_SIGNATURE]: ["Check JWT secret configuration", "Re-authenticate"],
      [TOKEN_ERROR_TYPES.INVALID_ISSUER]: ["Verify JWT issuer configuration"],
      [TOKEN_ERROR_TYPES.INVALID_AUDIENCE]: ["Verify JWT audience configuration"],
      NETWORK_TIMEOUT: ["Retry the request", "Check network connectivity"],
      TEMPORARY_SERVER_ERROR: ["Retry after delay", "Check server status"],
    };
    return s[this.type] || ["Contact support", "Try again later"];
  }
}

class AuthStrategy {
  name: string;
  priority: number;
  constructor(name: string, priority = 0) {
    this.name = name;
    this.priority = priority;
  }
  async authenticate(_req: any, _ctx: any = {}) {
    throw new Error("authenticate method must be implemented");
  }
  canHandle(_req: any, _ctx: any = {}) {
    return true;
  }
}

class JWTAuthStrategy extends AuthStrategy {
  constructor() {
    super("JWT", 100);
  }
  canHandle(request: any, _context: any = {}) {
    return !!(request.headers?.authorization || request.cookies?.accessToken);
  }
  async authenticate(request: any, _context: any = {}): Promise<any> {
    authLog.info("Attempting JWT authentication", {
      hasAuthHeader: !!request.headers?.authorization,
      hasCookie: !!request.cookies?.accessToken,
    });
    try {
      const authHeader = request.headers?.authorization;
      const cookieToken = request.cookies?.accessToken;
      const token = authHeader?.startsWith("Bearer ") ? authHeader.substring(7) : cookieToken;
      const result: any = await validateToken(token);
      if (result.valid) {
        authLog.success("JWT authentication successful", {
          userId: result.user.id,
          username: result.user.username,
          source: authHeader ? "header" : cookieToken ? "cookie" : null,
        });
        return {
          success: true,
          user: result.user,
          token,
          source: authHeader ? "header" : cookieToken ? "cookie" : null,
          strategy: this.name,
        };
      } else {
        throw new AuthenticationError(
          AUTH_ERROR_CATEGORIES.TOKEN_ISSUES,
          result.type,
          result.error,
          { source: result.source, details: result.details },
        );
      }
    } catch (error: any) {
      if (error instanceof AuthenticationError) throw error;
      throw new AuthenticationError(
        AUTH_ERROR_CATEGORIES.TOKEN_ISSUES,
        TOKEN_ERROR_TYPES.INVALID,
        `JWT authentication failed: ${error?.message}`,
        { originalError: error?.message },
      );
    }
  }
}

class GuestAuthStrategy extends AuthStrategy {
  constructor() {
    super("Guest", 10);
  }
  canHandle(_req: any, context: any = {}) {
    return context.allowGuest === true;
  }
  async authenticate(_req: any, context: any = {}): Promise<any> {
    authLog.info("Using guest authentication");
    const guestUser = {
      id: "guest",
      username: "guest",
      role: "guest",
      permissions: context.guestPermissions || ["read"],
    };
    return { success: true, user: guestUser, token: null, source: "guest", strategy: this.name };
  }
}

class ApiKeyAuthStrategy extends AuthStrategy {
  constructor() {
    super("ApiKey", 50);
  }
  canHandle(request: any, context: any = {}) {
    return !!(request.headers?.["x-api-key"] && context.allowApiKey);
  }
  async authenticate(request: any, context: any = {}): Promise<any> {
    const apiKey = request.headers["x-api-key"];
    const validApiKeys = context.validApiKeys || process.env.VALID_API_KEYS?.split(",") || [];
    authLog.info("Attempting API key authentication", {
      hasApiKey: !!apiKey,
      validKeysCount: validApiKeys.length,
    });
    if (!validApiKeys.includes(apiKey)) {
      throw new AuthenticationError(
        AUTH_ERROR_CATEGORIES.TOKEN_ISSUES,
        "INVALID_API_KEY",
        "Invalid or missing API key",
        { providedKey: apiKey ? "present" : "missing" },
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

export class AuthenticationManager {
  strategies: AuthStrategy[];
  constructor() {
    this.strategies = [new JWTAuthStrategy(), new ApiKeyAuthStrategy(), new GuestAuthStrategy()];
    this.strategies.sort((a, b) => b.priority - a.priority);
  }
  addStrategy(strategy: AuthStrategy) {
    this.strategies.push(strategy);
    this.strategies.sort((a, b) => b.priority - a.priority);
  }
  removeStrategy(name: string) {
    this.strategies = this.strategies.filter((s) => s.name !== name);
  }
  async authenticate(request: any, context: any = {}) {
    const startTime = Date.now();
    const errors: any[] = [];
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
        const result: any = await (strategy as any).authenticate(request, context);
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
      } catch (error: any) {
        authLog.warn(`Strategy ${strategy.name} failed`, {
          error: error?.message,
          type: error?.type,
          category: error?.category,
        });
        errors.push({
          strategy: strategy.name,
          error: error?.message,
          type: error?.type,
          category: error?.category,
          recoverable: error?.recoverable,
          suggestions: error?.suggestions,
        });
      }
    }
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
      },
    );
  }
  getFailureSuggestions(errors: any[]) {
    const s = new Set<string>();
    for (const e of errors) if (e.suggestions) e.suggestions.forEach((x: string) => s.add(x));
    s.add("Check authentication configuration");
    s.add("Verify request headers and cookies");
    return Array.from(s);
  }
  async authenticateWithRetry(request: any, context: any = {}, maxRetries = 2) {
    let lastError: any;
    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      try {
        authLog.info(`Authentication attempt ${attempt}/${maxRetries + 1}`);
        return await this.authenticate(request, context);
      } catch (error: any) {
        lastError = error;
        if (attempt <= maxRetries && error?.recoverable) {
          const delay = Math.min(1000 * Math.pow(2, attempt - 1), 5000);
          authLog.warn(`Authentication attempt ${attempt} failed, retrying in ${delay}ms`, {
            error: error?.message,
            recoverable: error?.recoverable,
          });
          await new Promise((r) => setTimeout(r, delay));
        } else {
          break;
        }
      }
    }
    throw lastError;
  }
}

export function createAuthMiddleware(options: any = {}) {
  const authManager = new AuthenticationManager();
  return async (req: any, res: any, next: any) => {
    try {
      const result = await authManager.authenticate(req, {
        allowGuest: options.allowGuest,
        allowApiKey: options.allowApiKey,
        requiredClaims: options.requiredClaims,
        guestPermissions: options.guestPermissions,
        servicePermissions: options.servicePermissions,
        validApiKeys: options.validApiKeys,
      });
      req.auth = result;
      req.user = result.user;
      next();
    } catch (error: any) {
      authLog.error("Authentication middleware failed", {
        path: req.path,
        method: req.method,
        error: error?.message,
        category: error?.category,
        type: error?.type,
      });
      res
        .status(401)
        .json({
          error: "Authentication failed",
          message: error?.message,
          category: error?.category,
          type: error?.type,
          suggestions: error?.suggestions,
          details: process.env.NODE_ENV === "development" ? error?.details : undefined,
          timestamp: error?.timestamp,
        });
    }
  };
}

export function createSocketAuthMiddleware(options: any = {}) {
  const authManager = new AuthenticationManager();
  return async (socket: any, next: any) => {
    try {
      const request = {
        headers: socket.handshake.headers,
        cookies: socket.handshake.auth?.cookies || {},
        query: socket.handshake.query,
      };
      const result = await authManager.authenticate(request, {
        allowGuest: options.allowGuest,
        allowApiKey: options.allowApiKey,
        requiredClaims: options.requiredClaims,
      });
      socket.auth = result;
      socket.user = result.user;
      authLog.success("Socket authentication successful", {
        socketId: socket.id,
        userId: result.user.id,
        strategy: result.strategy,
      });
      next();
    } catch (error: any) {
      authLog.error("Socket authentication failed", {
        socketId: socket.id,
        error: error?.message,
        category: error?.category,
        type: error?.type,
      });
      next(new Error(`Authentication failed: ${error?.message}`));
    }
  };
}

export default {
  AuthenticationManager,
  AuthenticationError,
  AUTH_ERROR_CATEGORIES,
  createAuthMiddleware,
  createSocketAuthMiddleware,
};
