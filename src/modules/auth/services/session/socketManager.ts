/**
 * Socket Management Module
 */

import { getSocketInstance } from '../../../../socket/index.js';
import logger from '../../../../config/logger.js';

export class SocketManager {
  // Rate limiting for frontend cache invalidation
  private static lastInvalidationCall: Map<string, number> = new Map();
  private static readonly INVALIDATION_COOLDOWN = 1000; // 1 second cooldown

  static async disconnectUserSockets(
    userId: string,
    reason: string = "SESSION_REVOKED",
    excludeSessionId?: string, // Exclude current session from disconnect
  ): Promise<boolean> {
    try {
      const io = getSocketInstance?.();
      if (!io) {
        logger.warn("Socket.IO not initialized; cannot disconnect user sockets");
        return false;
      }

      const allSockets = Array.from(io.sockets.sockets.values());
      const userSockets = allSockets.filter((s: any) => {
        // Exclude current session if provided
        if (excludeSessionId && s?.handshake?.headers?.cookie) {
          const cookies = s.handshake.headers.cookie.split(';').map((c: string) => c.trim());
          const sidCookie = cookies.find((c: string) => c.startsWith('sid='));
          if (sidCookie) {
            const sid = sidCookie.split('=')[1];
            if (sid === excludeSessionId) {
              return false; // Skip this socket
            }
          }
        }
        return s?.user?.id === userId;
      });

      if (userSockets.length === 0) {
        logger.debug(`No active sockets to disconnect for user ${userId}`);
        return true;
      }

      // Notify and disconnect immediately without delay
      // The 300ms delay created a race condition where old session could still be used
      for (const socket of userSockets) {
        try {
          // Notify client with a dedicated event before disconnecting
          const sessionExpiredPayload = {
            userId,
            reason,
            message: reason === 'LOGGED_IN_ELSEWHERE'
              ? 'You have been logged in from another device'
              : 'Your session has been revoked',
            timestamp: Date.now(),
            // Add friendly message for UI display
            displayMessage: reason === 'LOGGED_IN_ELSEWHERE'
              ? 'Your account was accessed from another device. Please log in again.'
              : 'Your session has expired. Please log in again.',
            requiresReauth: true
          };

          // Emit event and immediately disconnect (no delay to prevent race condition)
          (socket as any).emit("session:expired", sessionExpiredPayload);
          (socket as any).disconnect(true);
        } catch (e: any) {
          logger.warn(
            `Failed to disconnect socket ${(socket as any).id} for user ${userId}: ${e.message}`,
          );
        }
      }

      logger.info(`Disconnected ${userSockets.length} socket(s) for user ${userId} due to ${reason}`);
      return true;
    } catch (error: any) {
      logger.error(`disconnectUserSockets error for user ${userId}: ${error.message}`);
      return false;
    }
  }

  static async notifyFrontendCacheInvalidation(
    sessionKey: string, 
    userId?: string, 
    type: 'logout' | 'session_expired' | 'user_disabled' = 'logout'
  ): Promise<void> {
    try {
      // Rate limiting: prevent excessive calls for the same user
      const rateLimitKey = `${userId || 'unknown'}_${type}`;
      const now = Date.now();
      const lastCall = this.lastInvalidationCall.get(rateLimitKey);
      
      if (lastCall && (now - lastCall) < this.INVALIDATION_COOLDOWN) {
        logger.debug(`Frontend cache invalidation skipped due to rate limiting: ${sessionKey}`);
        return;
      }
      
      this.lastInvalidationCall.set(rateLimitKey, now);
      logger.debug(`Frontend cache invalidation requested for session key: ${sessionKey}`);
      
      // Get frontend URL from environment or use default
      const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
      const invalidationUrl = `${frontendUrl}/api/auth/invalidate-cache`;
      
      // Prepare request payload
      const payload = {
        sessionKey,
        userId,
        type,
        tokenHash: sessionKey,
        timestamp: new Date().toISOString()
      };
      
      // SECURITY FIX: Use signature-based authentication for cache invalidation
      const { prepareCacheInvalidationHeaders } = await import("../../../../utils/cacheSignature.js");
      const bodyData = JSON.stringify(payload);
      const headers = prepareCacheInvalidationHeaders(bodyData);

      // Make API call to frontend cache invalidation endpoint
      const response = await fetch(invalidationUrl, {
        method: 'POST',
        headers,
        body: bodyData,
        // Add timeout to prevent hanging
        signal: AbortSignal.timeout(2000) // 2 second timeout to prevent blocking
      });
      
      if (!response.ok) {
        const errorText = await response.text();
        logger.warn(`Frontend cache invalidation failed: ${response.status} - ${errorText}`);
        return;
      }
      
      const result = await response.json();
      if (result.success) {
        logger.info(`Frontend cache invalidation successful for session: ${sessionKey}`, {
          clearedKeys: result.clearedKeys?.length || 0
        });
      } else {
        logger.warn(`Frontend cache invalidation reported failure: ${result.error}`);
      }
      
    } catch (error: any) {
      // Log error but don't throw to avoid breaking the main logout flow
      if (error.name === 'TimeoutError') {
        logger.warn(`Frontend cache invalidation timeout for session: ${sessionKey}`);
      } else if (error.name === 'TypeError' && error.message.includes('fetch')) {
        logger.warn(`Frontend cache invalidation network error: ${error.message}`);
      } else {
        logger.error(`Error notifying frontend cache invalidation: ${error.message}`);
      }
    }
  }
}