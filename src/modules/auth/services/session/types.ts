/**
 * Session Service Types
 */

export interface SessionCacheStats {
  hits: number;
  misses: number;
  sets: number;
  deletes: number;
}

export interface SessionStats {
  database: {
    total: string;
    active: string;
    valid: string;
  };
  cache: {
    keys: number;
    stats: SessionCacheStats;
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

export interface CacheAuditEntry {
  timestamp: string;
  operation: 'get' | 'set' | 'delete' | 'invalidate' | 'clear';
  cacheType: 'session' | 'auth' | 'both';
  key?: string;
  userId?: string;
  sessionId?: string;
  success: boolean;
  duration?: number;
  metadata?: any;
}

export interface CachePerformanceMetrics {
  totalOperations: number;
  averageResponseTime: number;
  hitRate: number;
  errorRate: number;
  lastResetTime: string;
}