import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  verifyAccessToken as extractAndValidateToken,
} from "./jwt.js";
import { AuthenticationError, AUTH_ERROR_CATEGORIES } from "./auth-fallback.js";

export class AuthRecoveryManager {
  options: any;
  recoveryAttempts: Map<string, number>;
  log: any;
  constructor(options: any = {}) {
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
    const d = this.options.debugMode;
    return {
      info: (m: string, dta: any = {}) =>
        d && console.log(`\ud83d\udd04 [AUTH-RECOVERY] ${m}`, dta),
      success: (m: string, dta: any = {}) => d && console.log(`\u2705 [AUTH-RECOVERY] ${m}`, dta),
      error: (m: string, dta: any = {}) => d && console.log(`\u274c [AUTH-RECOVERY] ${m}`, dta),
      warn: (m: string, dta: any = {}) =>
        d && console.log(`\u26a0\ufe0f  [AUTH-RECOVERY] ${m}`, dta),
    };
  }

  async recoverAuthentication(request: any, originalError: any, context: any = {}) {
    const sessionId = this.generateSessionId(request);
    const attempts = this.recoveryAttempts.get(sessionId) || 0;
    this.log.info("Starting authentication recovery", {
      sessionId,
      originalError: originalError.type,
      category: originalError.category,
      recoverable: originalError.recoverable,
    });
    if (attempts >= this.options.maxRetryAttempts) {
      this.log.error("Maximum recovery attempts exceeded", { sessionId, attempts });
      throw new AuthenticationError(
        AUTH_ERROR_CATEGORIES.SYSTEM_ERROR as any,
        "MAX_RETRIES_EXCEEDED",
        "Maximum authentication recovery attempts exceeded",
        false,
        ["Clear browser cache and cookies", "Contact system administrator"] as any,
      );
    }
    this.recoveryAttempts.set(sessionId, attempts + 1);
    try {
      if (this.options.enableTokenRefresh && this.canAttemptTokenRefresh(originalError)) {
        this.log.info("Attempting token refresh recovery");
        const r = await this.attemptTokenRefresh(request, context);
        if (r.success) {
          this.log.success("Token refresh recovery successful");
          this.recoveryAttempts.delete(sessionId);
          return r;
        }
      }
      this.log.info("Attempting alternative token source recovery");
      const alt = await this.attemptAlternativeTokenSources(request, context);
      if (alt.success) {
        this.log.success("Alternative token source recovery successful");
        this.recoveryAttempts.delete(sessionId);
        return alt;
      }
      if (this.options.enableGuestFallback && context.allowGuest) {
        this.log.info("Attempting guest fallback recovery");
        const g = await this.attemptGuestFallback(request, context);
        if (g.success) {
          this.log.success("Guest fallback recovery successful");
          this.recoveryAttempts.delete(sessionId);
          return g;
        }
      }
      this.log.info("Attempting graceful degradation");
      const d = await this.attemptGracefulDegradation(request, context, originalError);
      if (d.success) {
        this.log.success("Graceful degradation successful");
        this.recoveryAttempts.delete(sessionId);
        return d;
      }
      this.log.error("All recovery strategies failed");
      throw this.createDetailedError(originalError, attempts + 1);
    } catch (recoveryError: any) {
      this.log.error("Recovery attempt failed", {
        error: recoveryError.message,
        attempt: attempts + 1,
      });
      if (attempts + 1 >= this.options.maxRetryAttempts) {
        this.recoveryAttempts.delete(sessionId);
        throw this.createDetailedError(originalError, attempts + 1, recoveryError);
      }
      await this.delay(this.options.retryDelayMs);
      throw recoveryError;
    }
  }

  async attemptTokenRefresh(request: any, _context: any) {
    try {
      const refreshToken = this.extractRefreshToken(request);
      if (!refreshToken) return { success: false, reason: "No refresh token available" };
      const refreshResult: any = await verifyRefreshToken(refreshToken as any);
      if (!refreshResult?.valid) return { success: false, reason: "Invalid refresh token" };
      // Derive user shape defensively from various possible return formats
      const rr: any = refreshResult;
      const rrUser: any =
        rr.user ||
        rr.payload?.user ||
        {
          id: rr.userId ?? rr.payload?.userId ?? rr.payload?.id,
          username: rr.username ?? rr.payload?.username,
          role: rr.role ?? rr.payload?.role,
        };
      const access = await generateAccessToken({
        id: rrUser.id,
        username: rrUser?.username,
        role: rrUser?.role,
      } as any);
      const refresh = await generateRefreshToken({
        id: rrUser.id,
        username: rrUser?.username,
        role: rrUser?.role,
      } as any);
      const newTokens = { accessToken: access.token, refreshToken: refresh.token };
      return {
        success: true,
        strategy: "TOKEN_REFRESH",
        user: rrUser,
        tokens: newTokens,
        source: "refresh",
      };
    } catch (error: any) {
      return { success: false, reason: error.message };
    }
  }

  async attemptAlternativeTokenSources(request: any, _context: any) {
    const sources = [
      { name: "cookie", extract: () => request.cookies?.accessToken },
      { name: "header-alt", extract: () => request.headers?.["x-access-token"] },
      { name: "body", extract: () => request.body?.token },
    ];
    for (const source of sources) {
      try {
        const token = source.extract();
        if (!token) continue;
        const result: any = await extractAndValidateToken(token);
        if (result.valid) {
          return {
            success: true,
            strategy: "ALTERNATIVE_SOURCE",
            user: result.user,
            source: source.name,
            token,
          };
        }
      } catch {
        continue;
      }
    }
    return { success: false, reason: "No valid alternative token sources" };
  }

  async attemptGuestFallback(_request: any, context: any) {
    try {
      if (!context.allowGuest) return { success: false, reason: "Guest access not allowed" };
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
    } catch (error: any) {
      return { success: false, reason: error.message };
    }
  }

  async attemptGracefulDegradation(request: any, context: any, originalError: any) {
    try {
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
    } catch (error: any) {
      return { success: false, reason: error.message };
    }
  }

  generateSessionId(request: any) {
    const ip = request.ip || request.connection?.remoteAddress || "unknown";
    const userAgent = request.headers?.["user-agent"] || "unknown";
    return `${ip}-${userAgent}`.replace(/[^a-zA-Z0-9-]/g, "").substring(0, 32);
  }
  extractRefreshToken(request: any) {
    return request.cookies?.refreshToken || request.headers?.["x-refresh-token"];
  }
  canAttemptTokenRefresh(error: any) {
    return (
      error.type === "EXPIRED" ||
      error.type === "INVALID_SIGNATURE" ||
      error.category === AUTH_ERROR_CATEGORIES.TOKEN_ISSUES
    );
  }
  isNonSensitiveOperation(request: any) {
    const publicPaths = ["/health", "/status", "/public", "/docs"];
    return publicPaths.some((p) => request.path?.startsWith(p));
  }

  createDetailedError(originalError: any, attempts: number, recoveryError: any = null) {
    const suggestions = [
      "Clear browser cookies and local storage",
      "Refresh the page and try again",
      "Check your internet connection",
      "Contact support if the problem persists",
    ];
    if (originalError.type === "EXPIRED") suggestions.unshift("Re-authenticate to get a new token");
    if (originalError.type === "INVALID_SIGNATURE")
      suggestions.unshift("Server configuration may have changed - try logging out and back in");
    return new AuthenticationError(
      AUTH_ERROR_CATEGORIES.USER_ISSUES as any,
      "RECOVERY_FAILED",
      `Authentication failed after ${attempts} recovery attempts: ${originalError.message}`,
      {
        originalError: originalError.type,
        recoveryAttempts: attempts,
        recoveryError: recoveryError?.message,
        timestamp: new Date().toISOString(),
      } as any,
      suggestions as any,
    );
  }

  delay(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  clearRecoveryAttempts(sessionId: string) {
    this.recoveryAttempts.delete(sessionId);
  }
  getRecoveryStats() {
    return {
      activeSessions: this.recoveryAttempts.size,
      totalAttempts: Array.from(this.recoveryAttempts.values()).reduce((sum, a) => sum + a, 0),
    };
  }
}

export class AuthErrorReporter {
  options: any;
  errorMetrics: Map<string, { count: number; lastSeen: string | null }>;
  errorHistory: any[];
  constructor(options: any = {}) {
    this.options = {
      enableMetrics: options.enableMetrics !== false,
      enableLogging: options.enableLogging !== false,
      logLevel: options.logLevel || "info",
      ...options,
    };
    this.errorMetrics = new Map();
    this.errorHistory = [];
  }
  reportError(error: any, context: any = {}) {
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
    if (this.options.enableMetrics) this.updateMetrics(error);
    if (this.options.enableLogging) this.logError(errorReport);
    this.errorHistory.push(errorReport);
    if (this.errorHistory.length > 100) this.errorHistory.shift();
    return errorReport;
  }
  updateMetrics(error: any) {
    const key = `${error.category}-${error.type}`;
    const current = this.errorMetrics.get(key) || { count: 0, lastSeen: null as any };
    this.errorMetrics.set(key, { count: current.count + 1, lastSeen: new Date().toISOString() });
  }
  logError(errorReport: any) {
    console.error("\ud83d\udea8 [AUTH-ERROR]", {
      timestamp: errorReport.timestamp,
      error: errorReport.error,
      path: errorReport.context.path,
      suggestions: errorReport.suggestions,
    });
  }
  getErrorStats() {
    const stats: any = {
      totalErrors: this.errorHistory.length,
      errorsByCategory: {},
      errorsByType: {},
      recentErrors: this.errorHistory.slice(-10),
    };
    for (const [key, data] of this.errorMetrics.entries()) {
      const [category, type] = key.split("-");
      (stats.errorsByCategory as any)[category] =
        ((stats.errorsByCategory as any)[category] || 0) + data.count;
      (stats.errorsByType as any)[type] = ((stats.errorsByType as any)[type] || 0) + data.count;
    }
    return stats;
  }
  clearHistory() {
    this.errorHistory = [];
    this.errorMetrics.clear();
  }
}

export const authRecoveryManager = new AuthRecoveryManager({
  debugMode: process.env.NODE_ENV === "development",
});
export const authErrorReporter = new AuthErrorReporter();
