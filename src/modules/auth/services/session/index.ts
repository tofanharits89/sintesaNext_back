/**
 * Modular Session Service
 *
 * Refactored for better maintainability and scalability while preserving all existing behavior.
 */

import {
  SimplifiedSessionManager,
  SessionStats,
  CleanupResult,
  DeleteResult,
} from "./sessionManager.js";
import { CacheManager } from "./cacheManager.js";
import { CacheInvalidator } from "./cacheInvalidator.js";
import { LoginManager } from "./loginManager.js";
import { SocketManager } from "./socketManager.js";
import { cacheCleanup, cacheStats } from "../../../../middleware/cacheMiddleware.js";
import { cache } from "../../../../services/cache.js";
import logger from "../../../../config/logger.js";

/**
 * Main Session Service Class
 * Acts as a facade for all session-related operations
 */
export class SessionService {
  // Authentication methods
  static async verifyAuthToken(token: string, options?: { deviceFingerprint?: string }) {
    // Direct JWT verification instead of using AuthService
    const { verifyAccessToken } = await import("../../../../utils/jwt.js");
    return verifyAccessToken(token);
  }

  // Session management methods
  static async getSessionByToken(token: string, options?: { deviceFingerprint?: string }) {
    return SimplifiedSessionManager.getSessionByToken(token);
  }

  static async getSessionByRefreshToken(
    refreshToken: string,
    options?: { deviceFingerprint?: string },
  ) {
    return SimplifiedSessionManager.getSessionByRefreshToken(refreshToken);
  }

  static async updateSession(sessionId: string, updates: any) {
    return SimplifiedSessionManager.updateSession(sessionId, updates);
  }

  static async updateSessionActivity(tokenOrHash: string) {
    return SimplifiedSessionManager.updateSessionActivity(tokenOrHash);
  }

  static async updateSessionActivityByUser(userId: string) {
    return SimplifiedSessionManager.updateSessionActivityByUser(userId);
  }

  static async deactivateSession(sessionId: string) {
    return SimplifiedSessionManager.deactivateSession(sessionId);
  }

  static async trackSocketConnection(tokenOrHash: string, socketId: string) {
    return SimplifiedSessionManager.trackSocketConnection(tokenOrHash, socketId);
  }

  static async trackSocketConnectionByUser(userId: string, socketId: string) {
    return SimplifiedSessionManager.trackSocketConnectionByUser(userId, socketId);
  }

  static async trackSocketDisconnection(tokenOrHash: string) {
    return SimplifiedSessionManager.trackSocketDisconnection(tokenOrHash);
  }

  static async trackSocketDisconnectionByUser(userId: string) {
    return SimplifiedSessionManager.trackSocketDisconnectionByUser(userId);
  }

  static async getActiveSocketSessions() {
    return SimplifiedSessionManager.getActiveSocketSessions();
  }

  static async cleanupExpiredSessions() {
    return SimplifiedSessionManager.cleanupExpiredSessions();
  }

  static async cleanupOldSessions(daysOld?: number) {
    return SimplifiedSessionManager.cleanupOldSessions(daysOld);
  }

  static async getSessionStats() {
    return SimplifiedSessionManager.getSessionStats();
  }

  // Cache management methods
  static getCacheStats() {
    return CacheManager.getCacheStats();
  }

  static getCacheAuditTrail(limit?: number) {
    return CacheManager.getCacheAuditTrail(limit);
  }

  static getCacheAuditTrailFiltered(filters: any, limit?: number) {
    return CacheManager.getCacheAuditTrailFiltered(filters, limit);
  }

  static resetCacheMetrics() {
    return CacheManager.resetMetrics();
  }

  static generateCacheHealthReport() {
    return CacheManager.generateHealthReport();
  }

  static clearCache() {
    return CacheManager.clearCache();
  }

  static generateCacheKeys(
    tokenHash?: string,
    refreshHash?: string,
    userId?: string,
    deviceFingerprint?: string,
  ) {
    return CacheManager.generateCacheKeys(tokenHash, refreshHash, userId, deviceFingerprint);
  }

  // Cache invalidation methods
  static async invalidateCacheOnLogoutEvent(
    userId: string,
    sessionId?: string,
    tokenHash?: string,
  ) {
    return CacheInvalidator.invalidateCacheOnLogoutEvent(userId, sessionId, tokenHash);
  }

  static async setCacheBypassForLogout(userId: string, tokenHash?: string) {
    return CacheInvalidator.setCacheBypassForLogout(userId, tokenHash);
  }

  static shouldBypassCacheForUser(userId: string, tokenHash?: string) {
    return CacheInvalidator.shouldBypassCacheForUser(userId, tokenHash);
  }

  static async invalidateUserCaches(userId: string) {
    return CacheInvalidator.invalidateUserCaches(userId);
  }

  static async invalidateSessionCaches(sessionId: string) {
    return CacheInvalidator.invalidateSessionCaches(sessionId);
  }

  static invalidateSessionCache(tokenOrHash?: string, refreshTokenOrHash?: string) {
    return CacheInvalidator.invalidateSessionCache(tokenOrHash, refreshTokenOrHash);
  }

  // Login management methods
  static async executeLoginCacheInvalidationWorkflow(userId: string, sessionInfo?: any) {
    return LoginManager.executeLoginCacheInvalidationWorkflow(userId, sessionInfo);
  }

  static async resetAuthenticationState(userId: string, newSessionId?: string) {
    return LoginManager.resetAuthenticationState(userId, newSessionId);
  }

  static async clearResidualUserCaches(userId: string) {
    return LoginManager.clearResidualUserCaches(userId);
  }

  static async clearUserCachesForLogin(userId: string) {
    return LoginManager.clearUserCachesForLogin(userId);
  }

  // Socket management methods
  static async disconnectUserSockets(userId: string, reason?: string) {
    return SocketManager.disconnectUserSockets(userId, reason);
  }

  static async notifyFrontendCacheInvalidation(
    sessionKey: string,
    userId?: string,
    type?: "logout" | "session_expired" | "user_disabled",
  ) {
    return SocketManager.notifyFrontendCacheInvalidation(sessionKey, userId, type);
  }

  // Security and optimization methods
  static optimizeCacheTTLForSecurity(
    operationType: "auth" | "session" | "refresh" | "health" | "critical",
    securityContext?: {
      isLogoutEvent?: boolean;
      isSuspiciousActivity?: boolean;
      isAccountSwitch?: boolean;
    },
  ) {
    // Simplified TTL optimization - return standard TTL values based on operation
    switch (operationType) {
      case "auth":
        return 15 * 60; // 15 minutes for auth operations
      case "session":
        return 30 * 60; // 30 minutes for session operations
      case "refresh":
        return 60 * 60; // 1 hour for refresh operations
      case "health":
        return 5 * 60; // 5 minutes for health checks
      case "critical":
        return securityContext?.isLogoutEvent ? 0 : 10 * 60; // Immediate on logout, 10 min for critical
      default:
        return 30 * 60; // Default 30 minutes
    }
  }

  // Cache cleanup automation methods (simplified)
  static startCacheCleanupAutomation() {
    try {
      logger.info("Cache cleanup automation started (handled by Redis TTL)");
    } catch (error: any) {
      logger.error(`Failed to start cache cleanup automation: ${error.message}`);
    }
  }

  static stopCacheCleanupAutomation() {
    try {
      logger.info("Cache cleanup automation stopped (handled by Redis TTL)");
    } catch (error: any) {
      logger.error(`Failed to stop cache cleanup automation: ${error.message}`);
    }
  }

  static getCacheCleanupStats() {
    return cacheCleanup.getStats();
  }

  static async forceCleanupExpiredEntries() {
    return cacheCleanup.performCleanup();
  }

  static async checkCacheHealth() {
    return cacheStats.getStats();
  }
}

/**
 * Initialize session cleanup scheduler
 */
export const initSessionCleanup = (): void => {
  // Clean up expired sessions every 30 minutes
  setInterval(
    async () => {
      try {
        await SimplifiedSessionManager.cleanupExpiredSessions();
      } catch (error: any) {
        logger.error(`Scheduled session cleanup failed: ${error.message}`);
      }
    },
    30 * 60 * 1000,
  ); // 30 minutes

  // Clean up old sessions daily at 2 AM
  const scheduleOldSessionCleanup = () => {
    const now = new Date();
    const tomorrow2AM = new Date(now);
    tomorrow2AM.setDate(tomorrow2AM.getDate() + 1);
    tomorrow2AM.setHours(2, 0, 0, 0);

    const msUntil2AM = tomorrow2AM.getTime() - now.getTime();

    setTimeout(async () => {
      try {
        await SimplifiedSessionManager.cleanupOldSessions();
      } catch (error: any) {
        logger.error(`Scheduled old session cleanup failed: ${error.message}`);
      }

      // Schedule next cleanup in 24 hours
      setInterval(
        async () => {
          try {
            await SimplifiedSessionManager.cleanupOldSessions();
          } catch (error: any) {
            logger.error(`Scheduled old session cleanup failed: ${error.message}`);
          }
        },
        24 * 60 * 60 * 1000,
      ); // 24 hours
    }, msUntil2AM);
  };

  scheduleOldSessionCleanup();

  logger.info("Session cleanup scheduler initialized");
};

export default SessionService;
