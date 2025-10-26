/**
 * Simplified Session Service Types
 */

export interface SessionStats {
  database: {
    total: string;
    active: string;
    valid: string;
  };
  cache: {
    keys: number;
  };
}

export interface CleanupResult {
  cleaned: number;
}

export interface DeleteResult {
  deleted: number;
}

export interface CacheKeyFormat {
  sessionKey: string; // Format: "session:token:{tokenHash}"
  authKey: string;    // Format: "auth:{tokenHash}"
  userKey: string;    // Format: "user:{userId}"
  refreshKey: string; // Format: "session:refresh:{refreshHash}"
}

export interface CacheInvalidationEvent {
  type: 'logout' | 'session_expired' | 'user_disabled';
  userId: string;
  sessionId?: string;
  tokenHash?: string;
  timestamp: string;
}