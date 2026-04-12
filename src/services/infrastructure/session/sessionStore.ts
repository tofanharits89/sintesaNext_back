/**
 * Hybrid Session Store - Database as source of truth, Redis as cache
 * Ensures sessions survive Redis restarts and provides reliable session management
 */

import crypto from 'crypto';
import { cache } from '../cache/cache.js';
import { Session } from '../../../models/index.js';
import { getSessionConfig } from '../../../config/sessionConfig.js';
import logger from '../../../config/logger.js';
import sequelize from '../../../config/sequelize.js';

export type SessionRecord = {
  sid: string;
  userId: string;
  role: string;
  createdAt: number;
  lastActivity: number;
  absoluteExpiresAt: number; // epoch ms
  rememberMe?: boolean;
  csrfTokenVersion: number;
};

export type SessionAttributes = {
  sid: string;
  userId: string;
  role: string;
  createdAt: Date;
  lastActivity: Date;
  expiresAt: Date;
  absoluteExpiresAt: number;
  rememberMe: boolean;
  csrfTokenVersion: number;
  csrfTokenHash?: string;
};

const key = {
  sid: (sid: string) => `session:sid:${sid}`,
  user: (userId: string) => `session:user:${userId}`,
};

function nowMs() { return Date.now(); }

export function generateSid(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Convert Sequelize Session model to SessionRecord
 */
function sessionToRecord(session: any): SessionRecord {
  return {
    sid: session.sid,
    userId: session.userId,
    role: session.role,
    createdAt: new Date(session.createdAt).getTime(),
    lastActivity: new Date(session.lastActivity).getTime(),
    absoluteExpiresAt: session.absoluteExpiresAt,
    rememberMe: session.rememberMe,
    csrfTokenVersion: session.csrfTokenVersion,
  };
}

/**
 * Convert SessionRecord to Sequelize attributes
 */
function recordToSessionAttributes(record: SessionRecord): SessionAttributes {
  return {
    sid: record.sid,
    userId: record.userId,
    role: record.role,
    createdAt: new Date(record.createdAt),
    lastActivity: new Date(record.lastActivity),
    expiresAt: new Date(record.absoluteExpiresAt), // Keep expires_at for backward compatibility
    absoluteExpiresAt: record.absoluteExpiresAt,
    rememberMe: record.rememberMe || false,
    csrfTokenVersion: record.csrfTokenVersion || 1,
  };
}

export async function createSession(userId: string, role: string, rememberMe = false, allowMultiSession = false): Promise<{ session: SessionRecord; csrfToken: string }> {
  const cfg = getSessionConfig(role, rememberMe);
  const absoluteMs = nowMs() + cfg.absoluteTimeout;

  // Simple Redis lock to prevent concurrent session creation
  const lockKey = `lock:session:${userId}`;
  const lockValue = generateSid(); // Random value for this lock
  const lockTTL = 5; // 5 seconds max lock time

  // Try to acquire lock (SET NX EX)
  let lockAcquired = false;
  try {
    lockAcquired = await cache.set(lockKey, lockValue, { ttl: lockTTL, nx: true });
  } catch (error: any) {
    logger.warn(`[SessionStore] Lock acquisition failed: ${error.message}`);
  }

  if (!lockAcquired) {
    // Wait briefly and retry once
    await new Promise(resolve => setTimeout(resolve, 100));
    try {
      lockAcquired = await cache.set(lockKey, lockValue, { ttl: lockTTL, nx: true });
    } catch { }
  }

  if (!lockAcquired) {
    throw new Error('Failed to acquire session lock - concurrent login detected');
  }

  const transaction = await sequelize.transaction();

  try {
    // Get current CSRF version and destroy old session in single transaction
    let csrfTokenVersion = 1;
    const existingSession = await Session.findOne({
      where: { userId },
      attributes: ['csrfTokenVersion'],
      order: [['createdAt', 'DESC']],
      transaction,
    });

    if (existingSession) {
      csrfTokenVersion = (existingSession.csrfTokenVersion || 0) + 1;
    }

    if (!allowMultiSession) {
      // Destroy old session within same transaction
      await Session.destroy({ where: { userId }, transaction });
    }

    const sid = generateSid();
    const record: SessionRecord = {
      sid,
      userId,
      role,
      createdAt: nowMs(),
      lastActivity: nowMs(),
      absoluteExpiresAt: absoluteMs,
      rememberMe,
      csrfTokenVersion,
    };

    // Generate CSRF token atomically
    const sidHash = crypto.createHash('sha256').update(sid).digest('hex');
    const csrfToken = crypto.randomBytes(32).toString('hex');
    const csrfTokenHash = crypto.createHash('sha256').update(csrfToken).digest('hex');

    // Create new session with CSRF hash within transaction
    const sessionAttrs: SessionAttributes = {
      ...recordToSessionAttributes(record),
      csrfTokenHash,
    };
    await Session.create(sessionAttrs, { transaction });

    await transaction.commit();

    logger.debug(`[SessionStore] Created session: ${sid} (CSRF v${csrfTokenVersion})`);

    // Cache both session and CSRF token
    const redisTTLSeconds = Math.floor(cfg.redisTTL / 1000);
    try {
      await Promise.all([
        cache.set(key.sid(sid), record, { ttl: redisTTLSeconds }),
        cache.set(key.user(userId), sid, { ttl: redisTTLSeconds }),
        // Store plain hash to match validator expectations
        cache.set(`csrf:sid:${sidHash}`, csrfTokenHash, { ttl: redisTTLSeconds }),
      ]);
      logger.debug(`[SessionStore] Cached session and CSRF: ${sid}`);
    } catch (error: any) {
      logger.warn(`[SessionStore] Cache write failed: ${error.message}`);
    }

    return { session: record, csrfToken };
  } catch (error: any) {
    await transaction.rollback();
    logger.error(`[SessionStore] Failed to create session: ${error.message}`);
    throw error;
  } finally {
    // Always release lock
    try {
      const currentValue = await cache.get(lockKey);
      if (currentValue === lockValue) {
        await cache.del(lockKey);
      }
    } catch (error: any) {
      logger.warn(`[SessionStore] Lock release failed: ${error.message}`);
    }
  }
}

export async function getSessionBySid(sid: string): Promise<SessionRecord | null> {
  // First, try to get from Redis cache (faster)
  try {
    const cached = await cache.get(key.sid(sid));
    if (cached) {
      logger.debug(`[SessionStore] Session found in Redis cache: ${sid}`);
      return cached;
    }
  } catch (error: any) {
    logger.warn(`[SessionStore] Redis cache read error: ${error.message}`);
  }

  // If not in Redis, read from database (source of truth)
  try {
    const session = await Session.findOne({ where: { sid } });
    if (!session) {
      logger.debug(`[SessionStore] Session not found in DB: ${sid}`);
      return null;
    }

    const record = sessionToRecord(session);

    // Cache in Redis for subsequent requests
    const cfg = getSessionConfig(record.role, record.rememberMe);
    const redisTTLSeconds = Math.floor(cfg.redisTTL / 1000);

    try {
      await cache.set(key.sid(sid), record, { ttl: redisTTLSeconds });
      logger.debug(`[SessionStore] Session cached from DB to Redis: ${sid}`);
    } catch (error: any) {
      logger.warn(`[SessionStore] Failed to cache session in Redis: ${error.message}`);
      // Continue without caching - session data from DB is still valid
    }

    return record;
  } catch (error: any) {
    logger.error(`[SessionStore] Database read error: ${error.message}`);
    return null;
  }
}

export async function touchSession(sid: string, role: string): Promise<void> {
  // Update database with current timestamp (atomic operation)
  const [updated] = await Session.update(
    { lastActivity: sequelize.fn('NOW') },
    { where: { sid }, returning: true }
  );

  if (updated === 0) {
    logger.warn(`[SessionStore] touchSession: Session ${sid} not found`);
    try {
      const cached = await cache.get(key.sid(sid));
      if (cached) {
        await cache.del(key.sid(sid));
        await cache.del(key.user(String(cached.userId)));
      }
    } catch (error: any) {
      logger.warn(`[SessionStore] Failed to clean up stale cache for ${sid}: ${error.message}`);
    }
    return;
  }

  // Refresh cache with updated session.
  // IMPORTANT: do not read via getSessionBySid() here because it prefers Redis and can return stale data.
  // If we wrote back stale data, lastActivity would never advance in cache and sessions would appear "inactive".
  let record: SessionRecord | null = null;
  try {
    const sessionModel = await Session.findOne({ where: { sid } });
    if (sessionModel) {
      record = sessionToRecord(sessionModel);
    }
  } catch (error: any) {
    logger.warn(`[SessionStore] Failed to read updated session from DB: ${error.message}`);
  }

  // Fallback: if DB read fails, update cached record's lastActivity to avoid breaking sliding window.
  if (!record) {
    try {
      const cached = await cache.get(key.sid(sid));
      if (cached) {
        record = { ...(cached as SessionRecord), lastActivity: nowMs() };
      }
    } catch (error: any) {
      logger.warn(`[SessionStore] Failed to read cached session for fallback: ${error.message}`);
    }
  }

  if (!record) {
    logger.warn(`[SessionStore] Session not found after update: ${sid}`);
    try {
      await cache.del(key.sid(sid));
    } catch (error: any) {
      logger.warn(`[SessionStore] Failed to delete missing session cache ${sid}: ${error.message}`);
    }
    return;
  }

  const cfg = getSessionConfig(record.role, record.rememberMe);
  const redisTTLSeconds = Math.floor(cfg.redisTTL / 1000);
  try {
    await cache.set(key.sid(sid), record, { ttl: redisTTLSeconds });
    await cache.set(key.user(record.userId), sid, { ttl: redisTTLSeconds });
    logger.debug(`[SessionStore] Updated session in Redis cache: ${sid}`);
  } catch (error: any) {
    logger.warn(`[SessionStore] Failed to update session in Redis: ${error.message}`);
    // Don't throw - DB has the updated session
  }
}

export async function destroySessionBySid(sid: string): Promise<void> {
  // Get userId from database before deletion (source of truth)
  let userId: string | null = null;
  try {
    const session = await Session.findOne({
      where: { sid },
      attributes: ['userId', 'csrfTokenVersion'],
    });
    if (session) {
      userId = session.userId;
    }
  } catch (error: any) {
    logger.warn(`[SessionStore] Failed to read session from DB before deletion: ${error.message}`);
  }

  // Delete from database (source of truth)
  const deleted = await Session.destroy({ where: { sid } });

  if (deleted > 0) {
    // Clear CSRF tokens before deleting session
    if (userId) {
      try {
        // Import dynamically to avoid circular dependency
        const { invalidateCSRFBySessionId } = await import('../../../utils/csrfSimple.js');
        await invalidateCSRFBySessionId(sid);
        logger.debug(`[SessionStore] Cleared CSRF tokens for destroyed session: ${sid}`);
      } catch (error: any) {
        logger.warn(`[SessionStore] Failed to clear CSRF tokens for session ${sid}: ${error.message}`);
        // Continue with cleanup even if CSRF clear fails
      }
    }

    // Only delete from Redis if DB deletion succeeded
    try {
      if (userId) {
        await cache.del(key.user(userId));
      }
      await cache.del(key.sid(sid));
      logger.debug(`[SessionStore] Destroyed session in Redis: ${sid}`);
    } catch (error: any) {
      logger.error(`[SessionStore] Failed to delete session from Redis, but DB deletion succeeded: ${error.message}`);
      // Redis will be stale, but DB is correct - acceptable
    }
  } else {
    logger.debug(`[SessionStore] No session found in DB to destroy: ${sid}`);
  }
}

export async function destroyUserSession(userId: string): Promise<void> {
  let cachedSid: string | null = null;
  let dbSid: string | null = null;
  try {
    const sidValue = await cache.get(key.user(userId));
    if (sidValue && typeof sidValue === 'string') {
      cachedSid = sidValue;
    }
  } catch (error: any) {
    logger.warn(`[SessionStore] Failed to read cached sid for user ${userId}: ${error.message}`);
  }

  if (!cachedSid) {
    try {
      const existingSession = await Session.findOne({
        where: { userId },
        attributes: ['sid', 'csrfTokenVersion'],
      });
      if (existingSession) {
        dbSid = existingSession.sid;
      }
    } catch (error: any) {
      logger.warn(`[SessionStore] Failed to read DB sid for user ${userId}: ${error.message}`);
    }
  }

  // Get CSRF token version before deletion to clear CSRF tokens
  let csrfVersion: number | null = null;
  try {
    const session = await Session.findOne({
      where: { userId },
      attributes: ['csrfTokenVersion'],
    });
    if (session) {
      csrfVersion = session.csrfTokenVersion;
    }
  } catch (error: any) {
    logger.warn(`[SessionStore] Failed to read CSRF version for user ${userId}: ${error.message}`);
  }

  // Delete from database (source of truth)
  const deleted = await Session.destroy({ where: { userId } });

  if (deleted > 0) {
    // Clear CSRF tokens before deleting session
    if (csrfVersion !== null) {
      try {
        // Import dynamically to avoid circular dependency
        const { invalidateCSRFBySessionId } = await import('../../../utils/csrfSimple.js');
        const sidToClear = cachedSid || dbSid;
        if (sidToClear) {
          await invalidateCSRFBySessionId(String(sidToClear));
          logger.debug(`[SessionStore] Cleared CSRF tokens for destroyed session: ${userId}`);
        }
      } catch (error: any) {
        logger.warn(`[SessionStore] Failed to clear CSRF tokens for user ${userId}: ${error.message}`);
        // Continue with cleanup even if CSRF clear fails
      }
    }

    // Only delete from Redis if DB deletion succeeded
    try {
      await cache.del(key.user(userId));
      const sidToDelete = cachedSid || dbSid;
      if (sidToDelete) {
        await cache.del(key.sid(String(sidToDelete)));
      }
      logger.debug(`[SessionStore] Destroyed user session in Redis: ${userId}`);
    } catch (error: any) {
      logger.error(`[SessionStore] Failed to delete user session from Redis, but DB deletion succeeded: ${error.message}`);
      // Redis will be stale, but DB is correct - acceptable
    }
  } else {
    logger.debug(`[SessionStore] No session found in DB to destroy for user: ${userId}`);
  }
}

export async function getSidForUser(userId: string): Promise<string | null> {
  // Try Redis first
  try {
    const sid = await cache.get(key.user(userId));
    if (sid && typeof sid === 'string' && sid.length > 0) {
      return sid;
    }
  } catch (error: any) {
    logger.warn(`[SessionStore] Redis read error: ${error.message}`);
  }

  // Fall back to database
  try {
    const session = await Session.findOne({ where: { userId } });
    if (session) {
      return session.sid;
    }
  } catch (error: any) {
    logger.error(`[SessionStore] Database read error: ${error.message}`);
  }

  return null;
}

export function getSessionTTLs(role: string, rememberMe = false) {
  const cfg = getSessionConfig(role, rememberMe);
  return {
    sessionTimeoutMs: cfg.sessionTimeout,
    absoluteTimeoutMs: cfg.absoluteTimeout,
    redisTTLSeconds: Math.floor(cfg.redisTTL / 1000),
  };
}

/**
 * Cleanup expired sessions from database
 * Should be called periodically
 */
export async function cleanupExpiredSessions(): Promise<number> {
  try {
    const now = Date.now();
    const expired = await Session.destroy({
      where: {
        absoluteExpiresAt: {
          [require('sequelize').Op.lt]: now,
        },
      },
    });

    logger.info(`[SessionStore] Cleaned up ${expired} expired sessions from database`);
    return expired;
  } catch (error: any) {
    logger.error(`[SessionStore] Failed to cleanup expired sessions: ${error.message}`);
    return 0;
  }
}

export default {
  generateSid,
  createSession,
  getSessionBySid,
  touchSession,
  destroySessionBySid,
  destroyUserSession,
  getSidForUser,
  getSessionTTLs,
  cleanupExpiredSessions,
};
