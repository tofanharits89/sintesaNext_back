// Simplified Session Service shim for compatibility
// Provides minimal surface used by existing code while using new sessionStore

import { cache } from './cache.js';
import { createSession, destroySessionBySid, getSessionBySid, touchSession, getSidForUser } from './sessionStore.js';

export class SessionService {
  // Diagnostics helpers
  static getCacheStats() {
    try {
      const metrics = cache.getMetrics();
      return { session: { keys: 0 }, auth: { keys: 0 }, metrics };
    } catch {
      return { session: { keys: 0 }, auth: { keys: 0 }, metrics: {} };
    }
  }

  static getHealthReport() {
    try {
      const metrics = cache.getMetrics();
      return { status: 'ok', issues: [], metrics };
    } catch {
      return { status: 'ok', issues: [], metrics: {} };
    }
  }

  // Legacy token verifier stub (sessions use cookies). Always invalid.
  static async verifyAuthToken(_token: string): Promise<{ valid: boolean; payload?: any }> {
    return { valid: false };
  }
}

export function initSessionCleanup() {
  // No-op: Redis TTL handles cleanup in simplified model
}

export default SessionService;
