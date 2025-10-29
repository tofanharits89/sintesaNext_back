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
  // TTL policy: use inactivity timeout for Redis TTL; enforce absolute separately
  const maxInactivitySec = cfg.inactivityTimeout;
  const absoluteMs = nowMs() + (cfg.absoluteSessionTimeout * 1000);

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

  await cache.set(key.sid(sid), rec, { ttl: maxInactivitySec });
  await cache.set(key.user(userId), sid, { ttl: maxInactivitySec });

  return rec;
}

export async function getSessionBySid(sid: string): Promise<SessionRecord | null> {
  const rec = await cache.get(key.sid(sid));
  return rec || null;
}

export async function touchSession(sid: string, role: string): Promise<void> {
  const rec = await getSessionBySid(sid);
  if (!rec) return;
  const cfg = getSessionConfig(role);
  const maxInactivitySec = cfg.inactivityTimeout;
  rec.lastActivity = nowMs();
  await cache.set(key.sid(sid), rec, { ttl: maxInactivitySec });
  await cache.set(key.user(rec.userId), sid, { ttl: maxInactivitySec });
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

export function getSessionTtls(role: string) {
  const cfg = getSessionConfig(role);
  return {
    inactivitySeconds: cfg.inactivityTimeout,
    absoluteSeconds: cfg.absoluteSessionTimeout,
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

