/**
 * Simple server-side session store using Redis (via shared cache)
 * Single-session-per-user enforced with mapping user->sid
 */

import crypto from 'crypto';
import { cache } from '../services/cache.js';
import { getSessionConfig } from '../config/sessionConfig.js';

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

export async function createSession(userId: string, role: string, rememberMe = false): Promise<SessionRecord> {
  const cfg = getSessionConfig(role, rememberMe);
  // TTL policy: use Redis TTL from config; enforce absolute separately
  const redisTTLSeconds = Math.floor(cfg.redisTTL / 1000);
  const absoluteMs = nowMs() + cfg.absoluteTimeout;

  const existingSid = await cache.get(key.user(userId));
  if (existingSid) {
    // ensure old session is gone
    await cache.del(key.sid(String(existingSid)));
  }

  const sid = generateSid();
  const rec: SessionRecord = {
    sid,
    userId,
    role,
    createdAt: nowMs(),
    lastActivity: nowMs(),
    absoluteExpiresAt: absoluteMs,
    rememberMe,
  };

  await cache.set(key.sid(sid), rec, { ttl: redisTTLSeconds });
  await cache.set(key.user(userId), sid, { ttl: redisTTLSeconds });

  return rec;
}

export async function getSessionBySid(sid: string): Promise<SessionRecord | null> {
  const rec = await cache.get(key.sid(sid));
  return rec || null;
}

export async function touchSession(sid: string, role: string): Promise<void> {
  const rec = await getSessionBySid(sid);
  if (!rec) return;
  const cfg = getSessionConfig(role, rec.rememberMe);
  const redisTTLSeconds = Math.floor(cfg.redisTTL / 1000);
  rec.lastActivity = nowMs();
  await cache.set(key.sid(sid), rec, { ttl: redisTTLSeconds });
  await cache.set(key.user(rec.userId), sid, { ttl: redisTTLSeconds });
}

export async function destroySessionBySid(sid: string): Promise<void> {
  const rec = await getSessionBySid(sid);
  if (rec) {
    await cache.del(key.user(rec.userId));
  }
  await cache.del(key.sid(sid));
}

export async function destroyUserSession(userId: string): Promise<void> {
  const sid = await cache.get(key.user(userId));
  if (sid) {
    await cache.del(key.sid(String(sid)));
    await cache.del(key.user(userId));
  }
}

export async function getSidForUser(userId: string): Promise<string | null> {
  const sid = await cache.get(key.user(userId));
  return (typeof sid === 'string' && sid.length > 0) ? sid : null;
}

export function getSessionTtls(role: string, rememberMe = false) {
  const cfg = getSessionConfig(role, rememberMe);
  return {
    sessionTimeoutMs: cfg.sessionTimeout,
    absoluteTimeoutMs: cfg.absoluteTimeout,
    redisTTLSeconds: Math.floor(cfg.redisTTL / 1000),
  };
}

export default {
  generateSid,
  createSession,
  getSessionBySid,
  touchSession,
  destroySessionBySid,
  destroyUserSession,
  getSidForUser,
  getSessionTtls,
};

