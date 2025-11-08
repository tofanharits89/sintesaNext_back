/**
 * Hybrid Session Store - Database as source of truth, Redis as cache
 * Ensures sessions survive Redis restarts and provides reliable session management
 */

import crypto from 'crypto';
import { cache } from './cache.js';
import { Session } from '../models/index.js';
import { getSessionConfig } from '../config/sessionConfig.js';
import logger from '../config/logger.js';

export type SessionRecord = {
  sid: string;
  userId: string;
  role: string;
  createdAt: number;
  lastActivity: number;
  absoluteExpiresAt: number; // epoch ms
  rememberMe?: boolean;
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
  };
}

/**
 * Convert SessionRecord to Sequelize attributes
 */
function recordToSessionAttributes(record: SessionRecord) {
  return {
    sid: record.sid,
    userId: record.userId,
    role: record.role,
    createdAt: new Date(record.createdAt),
    lastActivity: new Date(record.lastActivity),
    absoluteExpiresAt: record.absoluteExpiresAt,
    rememberMe: record.rememberMe || false,
  };
}

export async function createSession(userId: string, role: string, rememberMe = false): Promise<SessionRecord> {
  const cfg = getSessionConfig(role, rememberMe);
  const absoluteMs = nowMs() + cfg.absoluteTimeout;

  const sid = generateSid();
  const record: SessionRecord = {
    sid,
    userId,
    role,
    createdAt: nowMs(),
    lastActivity: nowMs(),
    absoluteExpiresAt: absoluteMs,
    rememberMe,
  };

  const redisTTLSeconds = Math.floor(cfg.redisTTL / 1000);

  // First, destroy any existing session for this user (enforce single session)
  await destroyUserSession(userId);

  // Write to database (source of truth)
  try {
    await Session.create(recordToSessionAttributes(record));
    logger.debug(`[SessionStore] Created session in DB: ${sid}`);
  } catch (error: any) {
    logger.error(`[SessionStore] Failed to create session in DB: ${error.message}`);
    throw error;
  }

  // Write to Redis cache for performance
  try {
    await cache.set(key.sid(sid), record, { ttl: redisTTLSeconds });
    await cache.set(key.user(userId), sid, { ttl: redisTTLSeconds });
    logger.debug(`[SessionStore] Cached session in Redis: ${sid}`);
  } catch (error: any) {
    logger.warn(`[SessionStore] Failed to cache session in Redis: ${error.message}`);
    // Don't fail if Redis write fails - database has the session
  }

  return record;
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
  // First get the current session
  const session = await getSessionBySid(sid);
  if (!session) {
    logger.warn(`[SessionStore] touchSession called for non-existent session: ${sid}`);
    return;
  }

  // Update lastActivity
  session.lastActivity = nowMs();

  // Get TTL config
  const cfg = getSessionConfig(role, session.rememberMe);
  const redisTTLSeconds = Math.floor(cfg.redisTTL / 1000);

  // Update database (source of truth)
  try {
    await Session.update(
      { lastActivity: new Date(session.lastActivity) },
      { where: { sid } }
    );
    logger.debug(`[SessionStore] Updated session lastActivity in DB: ${sid}`);
  } catch (error: any) {
    logger.error(`[SessionStore] Failed to update session in DB: ${error.message}`);
    // Continue to update Redis even if DB update fails
  }

  // Update Redis cache
  try {
    await cache.set(key.sid(sid), session, { ttl: redisTTLSeconds });
    await cache.set(key.user(session.userId), sid, { ttl: redisTTLSeconds });
    logger.debug(`[SessionStore] Updated session in Redis cache: ${sid}`);
  } catch (error: any) {
    logger.warn(`[SessionStore] Failed to update session in Redis: ${error.message}`);
    // Don't throw - DB has the updated session
  }
}

export async function destroySessionBySid(sid: string): Promise<void> {
  // Delete from database
  try {
    await Session.destroy({ where: { sid } });
    logger.debug(`[SessionStore] Destroyed session in DB: ${sid}`);
  } catch (error: any) {
    logger.error(`[SessionStore] Failed to destroy session in DB: ${error.message}`);
  }

  // Delete from Redis
  try {
    const session = await cache.get(key.sid(sid));
    if (session) {
      await cache.del(key.user(session.userId));
    }
    await cache.del(key.sid(sid));
    logger.debug(`[SessionStore] Destroyed session in Redis: ${sid}`);
  } catch (error: any) {
    logger.warn(`[SessionStore] Failed to destroy session in Redis: ${error.message}`);
  }
}

export async function destroyUserSession(userId: string): Promise<void> {
  // Find the session in database
  const session = await Session.findOne({ where: { userId } });

  if (session) {
    // Delete from database
    try {
      await Session.destroy({ where: { userId } });
      logger.debug(`[SessionStore] Destroyed user session in DB: ${userId}`);
    } catch (error: any) {
      logger.error(`[SessionStore] Failed to destroy user session in DB: ${error.message}`);
    }

    // Delete from Redis
    try {
      const sid = session.sid;
      await cache.del(key.sid(sid));
      await cache.del(key.user(userId));
      logger.debug(`[SessionStore] Destroyed user session in Redis: ${userId}`);
    } catch (error: any) {
      logger.warn(`[SessionStore] Failed to destroy user session in Redis: ${error.message}`);
    }
  } else {
    // Session not in DB, just clear Redis
    try {
      const sid = await cache.get(key.user(userId));
      if (sid) {
        await cache.del(key.sid(String(sid)));
        await cache.del(key.user(userId));
      }
    } catch (error: any) {
      logger.warn(`[SessionStore] Failed to clear user session in Redis: ${error.message}`);
    }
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
