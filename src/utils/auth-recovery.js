/**
 * Authentication Recovery and Fallback Mechanisms
 *
 * Provides comprehensive fallback strategies and detailed error reporting
 * for socket authentication failures
 */

import { generateAccessToken, generateRefreshToken } from "./jwt-optimized.js";
import { extractAndValidateToken } from "./token-validator.js";
import { AuthenticationError, AUTH_ERROR_CATEGORIES } from "./auth-fallback.js";

/**
 * Enhanced authentication recovery system
 */
export class AuthRecoveryManager {
  constructor(options = {}) {
    this.options = {
      maxRetryAttempts: options.maxRetryAttempts || 3,
      retryDelayMs: options.retryDelayMs || 1000,
      enableTokenRefresh: options.enableTokenRefresh !== false,
      enableGuestFallback: options.enableGuestFallback || false,
      debugMode: options.debugMode || false,
      ...options,
    };

    this.recoveryAttempts = new Map();
    this.log = this.createLogger();
  }

  createLogger() {
    const debugMode = this.options.debugMode;
    return {
      info: (msg, data = {}) =>
        debugMode && console.log(`🔄 [AUTH-RECOVERY] ${msg}`, data),
      success: (msg, data = {}) =>
        debugMode && console.log(`✅ [AUTH-RECOVERY] ${msg}`, data),
      error: (msg, data = {}) =>
        debugMode && console.log(`❌ [AUTH-RECOVERY] ${msg}`, data),
      warn: (msg, data = {}) =>
        debugMode && console.log(`⚠️  [AUTH-RECOVERY] ${msg}`, data),
    };
  }

  /**
   * Attempt authentication recovery with multiple fallback strategies
   */
  async recoverAuthentication(request, originalError, context = {}) {
    const sessionId = this.generateSessionId(request);
    const attemptKey = `${sessionId}-${Date.now()}`;

    this.log.info("Starting authentication recovery", {
      sessionId,
      originalError: originalError.type,
      category: originalError.category,
      recoverable: originalError.recoverable,
    });

    // Check if we've exceeded retry attempts for this session
    const attempts = this.recoveryAttempts.get(sessionId) || 0;
    if (attempts >= this.options.maxRetryAttempts) {
      this.log.error("Maximum recovery attempts exceeded", {
        sessionId,
        attempts,
      });
      throw new AuthenticationError(
        "Maximum authentication recovery attempts exceeded",
        AUTH_ERROR_CATEGORIES.SYSTEM_ERROR,
        "MAX_RETRIES_EXCEEDED",
        false,
        ["Clear browser cache and cookies", "Contact system administrator"]
      );
    }

    this.recoveryAttempts.set(sessionId, attempts + 1);

    try {
      // Strategy 1: Token refresh if available
      if (
        this.options.enableTokenRefresh &&
        this.canAttemptTokenRefresh(originalError)
      ) {
        this.log.info("Attempting token refresh recovery");
        const refreshResult = await this.attemptTokenRefresh(request, context);
        if (refreshResult.success) {
          this.log.success("Token refresh recovery successful");
          this.recoveryAttempts.delete(sessionId);
          return refreshResult;
        }
      }

      // Strategy 2: Alternative token sources
      this.log.info("Attempting alternative token source recovery");
      const altSourceResult = await this.attemptAlternativeTokenSources(
        request,
        context
      );
      if (altSourceResult.success) {
        this.log.success("Alternative token source recovery successful");
        this.recoveryAttempts.delete(sessionId);
        return altSourceResult;
      }

      // Strategy 3: Guest fallback if enabled
      if (this.options.enableGuestFallback && context.allowGuest) {
        this.log.info("Attempting guest fallback recovery");
        const guestResult = await this.attemptGuestFallback(request, context);
        if (guestResult.success) {
          this.log.success("Guest fallback recovery successful");
          this.recoveryAttempts.delete(sessionId);
          return guestResult;
        }
      }

      // Strategy 4: Graceful degradation
      this.log.info("Attempting graceful degradation");
      const degradedResult = await this.attemptGracefulDegradation(
        request,
        context,
        originalError
      );
      if (degradedResult.success) {
        this.log.success("Graceful degradation successful");
        this.recoveryAttempts.delete(sessionId);
        return degradedResult;
      }

      // All recovery strategies failed
      this.log.error("All recovery strategies failed");
      throw this.createDetailedError(originalError, attempts + 1);
    } catch (recoveryError) {
      this.log.error("Recovery attempt failed", {
        error: recoveryError.message,
        attempt: attempts + 1,
      });

      // If this was our last attempt, provide detailed error
      if (attempts + 1 >= this.options.maxRetryAttempts) {
        this.recoveryAttempts.delete(sessionId);
        throw this.createDetailedError(
          originalError,
          attempts + 1,
          recoveryError
        );
      }

      // Wait before next attempt
      await this.delay(this.options.retryDelayMs);
      throw recoveryError;
    }
  }

  /**
   * Attempt token refresh using refresh token
   */
  async attemptTokenRefresh(request, context) {
    try {
      const refreshToken = this.extractRefreshToken(request);
      if (!refreshToken) {
        return { success: false, reason: "No refresh token available" };
      }

      // Validate refresh token
      const refreshResult = await extractAndValidateToken(
        { headers: { authorization: `Bearer ${refreshToken}` } },
        { requiredClaims: ["userId", "username"], tokenType: "refresh" }
      );

      if (!refreshResult.valid) {
        return { success: false, reason: "Invalid refresh token" };
      }

      // Generate new access token
      const access = await generateAccessToken({
        id: refreshResult.user.id,
        username: refreshResult.user.username,
        role: refreshResult.user.role,
      });
      const refresh = await generateRefreshToken({
        id: refreshResult.user.id,
        username: refreshResult.user.username,
        role: refreshResult.user.role,
      });
      const newTokens = {
        accessToken: access.token,
        refreshToken: refresh.token,
      };

      return {
        success: true,
        strategy: "TOKEN_REFRESH",
        user: refreshResult.user,
        tokens: newTokens,
        source: "refresh",
      };
    } catch (error) {
      return { success: false, reason: error.message };
    }
  }

  /**
   * Try alternative token sources (cookie, query, etc.)
   */
  async attemptAlternativeTokenSources(request, context) {
    const sources = [
      { name: "cookie", extract: () => request.cookies?.accessToken },
      { name: "query", extract: () => request.query?.token },
      {
        name: "header-alt",
        extract: () => request.headers?.["x-access-token"],
      },
      { name: "body", extract: () => request.body?.token },
    ];

    for (const source of sources) {
      try {
        const token = source.extract();
        if (!token) continue;

        const mockRequest = {
          headers: { authorization: `Bearer ${token}` },
          cookies: {},
          query: {},
        };

        const result = await extractAndValidateToken(mockRequest, {
          requiredClaims: ["userId", "username"],
        });

        if (result.valid) {
          return {
            success: true,
            strategy: "ALTERNATIVE_SOURCE",
            user: result.user,
            source: source.name,
            token,
          };
        }
      } catch (error) {
        // Continue to next source
        continue;
      }
    }

    return { success: false, reason: "No valid alternative token sources" };
  }

  /**
   * Attempt guest fallback authentication
   */
  async attemptGuestFallback(request, context) {
    try {
      if (!context.allowGuest) {
        return { success: false, reason: "Guest access not allowed" };
      }

      const guestUser = {
        id: "guest",
        username: "guest",
        role: "guest",
        permissions: context.guestPermissions || ["read"],
      };

      return {
        success: true,
        strategy: "GUEST_FALLBACK",
        user: guestUser,
        source: "fallback",
        limited: true,
      };
    } catch (error) {
      return { success: false, reason: error.message };
    }
  }

  /**
   * Attempt graceful degradation with limited functionality
   */
  async attemptGracefulDegradation(request, context, originalError) {
    try {
      // Provide limited anonymous access for non-sensitive operations
      if (context.allowAnonymous && this.isNonSensitiveOperation(request)) {
        const anonymousUser = {
          id: "anonymous",
          username: "anonymous",
          role: "anonymous",
          permissions: ["read-public"],
        };

        return {
          success: true,
          strategy: "GRACEFUL_DEGRADATION",
          user: anonymousUser,
          source: "degraded",
          limited: true,
          originalError: originalError.type,
        };
      }

      return { success: false, reason: "Graceful degradation not applicable" };
    } catch (error) {
      return { success: false, reason: error.message };
    }
  }

  /**
   * Helper methods
   */
  generateSessionId(request) {
    const ip = request.ip || request.connection?.remoteAddress || "unknown";
    const userAgent = request.headers?.["user-agent"] || "unknown";
    return `${ip}-${userAgent}`.replace(/[^a-zA-Z0-9-]/g, "").substring(0, 32);
  }

  extractRefreshToken(request) {
    return (
      request.cookies?.refreshToken ||
      request.headers?.["x-refresh-token"] ||
      request.query?.refreshToken
    );
  }

  canAttemptTokenRefresh(error) {
    return (
      error.type === "EXPIRED" ||
      error.type === "INVALID_SIGNATURE" ||
      error.category === AUTH_ERROR_CATEGORIES.TOKEN_ISSUES
    );
  }

  isNonSensitiveOperation(request) {
    const publicPaths = ["/health", "/status", "/public", "/docs"];
    return publicPaths.some((path) => request.path?.startsWith(path));
  }

  createDetailedError(originalError, attempts, recoveryError = null) {
    const suggestions = [
      "Clear browser cookies and local storage",
      "Refresh the page and try again",
      "Check your internet connection",
      "Contact support if the problem persists",
    ];

    if (originalError.type === "EXPIRED") {
      suggestions.unshift("Re-authenticate to get a new token");
    }

    if (originalError.type === "INVALID_SIGNATURE") {
      suggestions.unshift(
        "Server configuration may have changed - try logging out and back in"
      );
    }

    return new AuthenticationError(
      `Authentication failed after ${attempts} recovery attempts: ${originalError.message}`,
      originalError.category,
      "RECOVERY_FAILED",
      false,
      suggestions,
      {
        originalError: originalError.type,
        recoveryAttempts: attempts,
        recoveryError: recoveryError?.message,
        timestamp: new Date().toISOString(),
      }
    );
  }

  delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Clear recovery attempts for a session
   */
  clearRecoveryAttempts(sessionId) {
    this.recoveryAttempts.delete(sessionId);
  }

  /**
   * Get recovery statistics
   */
  getRecoveryStats() {
    return {
      activeSessions: this.recoveryAttempts.size,
      totalAttempts: Array.from(this.recoveryAttempts.values()).reduce(
        (sum, attempts) => sum + attempts,
        0
      ),
    };
  }
}

/**
 * Enhanced error reporting utilities
 */
export class AuthErrorReporter {
  constructor(options = {}) {
    this.options = {
      enableMetrics: options.enableMetrics !== false,
      enableLogging: options.enableLogging !== false,
      logLevel: options.logLevel || "info",
      ...options,
    };

    this.errorMetrics = new Map();
    this.errorHistory = [];
  }

  /**
   * Report authentication error with detailed context
   */
  reportError(error, context = {}) {
    const errorReport = {
      timestamp: new Date().toISOString(),
      error: {
        message: error.message,
        category: error.category,
        type: error.type,
        recoverable: error.recoverable,
      },
      context: {
        path: context.path,
        method: context.method,
        userAgent: context.userAgent,
        ip: context.ip,
        sessionId: context.sessionId,
      },
      suggestions: error.suggestions || [],
      metadata: error.metadata || {},
    };

    if (this.options.enableMetrics) {
      this.updateMetrics(error);
    }

    if (this.options.enableLogging) {
      this.logError(errorReport);
    }

    this.errorHistory.push(errorReport);

    // Keep only last 100 errors
    if (this.errorHistory.length > 100) {
      this.errorHistory.shift();
    }

    return errorReport;
  }

  updateMetrics(error) {
    const key = `${error.category}-${error.type}`;
    const current = this.errorMetrics.get(key) || { count: 0, lastSeen: null };
    this.errorMetrics.set(key, {
      count: current.count + 1,
      lastSeen: new Date().toISOString(),
    });
  }

  logError(errorReport) {
    console.error("🚨 [AUTH-ERROR]", {
      timestamp: errorReport.timestamp,
      error: errorReport.error,
      path: errorReport.context.path,
      suggestions: errorReport.suggestions,
    });
  }

  /**
   * Get error statistics
   */
  getErrorStats() {
    const stats = {
      totalErrors: this.errorHistory.length,
      errorsByCategory: {},
      errorsByType: {},
      recentErrors: this.errorHistory.slice(-10),
    };

    for (const [key, data] of this.errorMetrics.entries()) {
      const [category, type] = key.split("-");
      stats.errorsByCategory[category] =
        (stats.errorsByCategory[category] || 0) + data.count;
      stats.errorsByType[type] = (stats.errorsByType[type] || 0) + data.count;
    }

    return stats;
  }

  /**
   * Clear error history and metrics
   */
  clearHistory() {
    this.errorHistory = [];
    this.errorMetrics.clear();
  }
}

// Export default instances
export const authRecoveryManager = new AuthRecoveryManager({ debugMode: true });
export const authErrorReporter = new AuthErrorReporter();
