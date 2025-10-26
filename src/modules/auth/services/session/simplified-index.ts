/**
 * Simplified Session Service
 * Clean facade for session operations without device fingerprinting
 */

import { SimplifiedSessionService as BaseSimplifiedSessionService } from "./simplified-session-service.js";
import { SimplifiedCacheManager } from "./simplified-cache-manager.js";
import { CacheInvalidator } from "./cacheInvalidator.js";
import { LoginManager } from "./loginManager.js";
import { SocketManager } from "./socketManager.js";

/**
 * Simplified Session Service Class
 * Acts as a facade for session operations
 */
export class SimplifiedSessionService {
  // Token verification (for backward compatibility)
  static async verifyAuthToken(token: string, options?: any): Promise<{ valid: boolean; error?: string; errorType?: string; payload?: any }> {
    return BaseSimplifiedSessionService.verifyAuthToken(token, options);
  }

  // Session management methods
  static async getSessionByToken(token: string): Promise<any> {
    return BaseSimplifiedSessionService.getSessionByToken(token);
  }

  static async updateSessionActivity(tokenOrHash: string): Promise<boolean> {
    return BaseSimplifiedSessionService.updateSessionActivity(tokenOrHash);
  }

  static async deactivateSession(sessionId: string): Promise<boolean> {
    return BaseSimplifiedSessionService.deactivateSession(sessionId);
  }

  static async cleanupExpiredSessions(): Promise<{ cleaned: number }> {
    return BaseSimplifiedSessionService.cleanupExpiredSessions();
  }

  static async getSessionStats(): Promise<any> {
    return BaseSimplifiedSessionService.getSessionStats();
  }

  // Cache management methods
  static getCacheStats() {
    return SimplifiedCacheManager.getCacheStats();
  }

  static generateCacheKeys(tokenHash?: string, refreshHash?: string, userId?: string) {
    return SimplifiedCacheManager.generateCacheKeys(tokenHash, refreshHash, userId);
  }

  static clearCache() {
    return SimplifiedCacheManager.clearCache();
  }

  // Cache invalidation methods (kept for compatibility)
  static async invalidateCacheOnLogoutEvent(
    userId: string,
    sessionId?: string,
    tokenHash?: string,
  ) {
    return CacheInvalidator.invalidateCacheOnLogoutEvent(userId, sessionId, tokenHash);
  }

  static async invalidateUserCaches(userId: string) {
    return CacheInvalidator.invalidateUserCaches(userId);
  }

  // Login management methods (kept for compatibility)
  static async executeLoginCacheInvalidationWorkflow(userId: string, sessionInfo?: any) {
    return LoginManager.executeLoginCacheInvalidationWorkflow(userId, sessionInfo);
  }

  static async clearUserCachesForLogin(userId: string) {
    return LoginManager.clearUserCachesForLogin(userId);
  }

  // Socket management methods (kept for compatibility)
  static async disconnectUserSockets(userId: string, reason?: string) {
    return SocketManager.disconnectUserSockets(userId, reason);
  }

  // Simple cache optimization (removed device fingerprinting complexity)
  static optimizeCacheTTLForSecurity(
    operationType: "auth" | "session" | "refresh" | "health" | "critical",
  ) {
    switch (operationType) {
      case "auth":
        return 15 * 60; // 15 minutes
      case "session":
        return 30 * 60; // 30 minutes
      case "refresh":
        return 60 * 60; // 1 hour
      case "health":
        return 5 * 60; // 5 minutes
      case "critical":
        return 10 * 60; // 10 minutes
      default:
        return 30 * 60; // Default 30 minutes
    }
  }
}

/**
 * Initialize session cleanup scheduler
 */
export const initSimplifiedSessionCleanup = (): void => {
  // Clean up expired sessions every 30 minutes
  setInterval(
    async () => {
      try {
        await SimplifiedSessionService.cleanupExpiredSessions();
      } catch (error: any) {
        console.error(`Scheduled session cleanup failed: ${error.message}`);
      }
    },
    30 * 60 * 1000,
  ); // 30 minutes

  console.log("Simplified session cleanup scheduler initialized");
};

export default SimplifiedSessionService;