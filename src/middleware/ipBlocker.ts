/**
 * IP Blocking Middleware
 *
 * Blocks IPs that repeatedly violate rate limits or show suspicious behavior
 */

import { Request, Response, NextFunction } from "express";
import { cache, getTTLSeconds } from "../services/infrastructure/cache/cache.js";
import logger from "../config/logger.js";

const BLOCK_DURATION = 60 * 60 * 1000; // 1 hour in milliseconds
const MAX_VIOLATIONS = 10; // Block after 10 violations
const VIOLATION_WINDOW = 3600; // 1 hour in seconds

interface BlockInfo {
  blocked: boolean;
  reason?: string;
  expiresAt?: number;
  violations?: number;
}

interface BlockRecord {
  reason: string;
  blockedAt: number; // epoch ms
  blockedUntil: number; // epoch ms
}

/**
 * Get client IP address from request
 */
function getClientIP(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string") {
    return forwarded.split(",")[0].trim();
  }
  return req.ip || req.socket.remoteAddress || "unknown";
}

/**
 * Check if IP is blocked
 */
export async function checkIPBlock(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void | Response> {
  try {
    // Skip IP blocking if disabled (useful for local networks with shared IP/NAT)
    if (process.env.IP_BLOCKING_ENABLED === "false") {
      return next();
    }

    const ip = getClientIP(req);
    const blockKey = `ip:block:${ip}`;

    // Check if IP is blocked
    const record = (await cache.get(blockKey)) as BlockRecord | string | null;
    if (record) {
      let reason: string | undefined;
      let blockedAt: number;
      let blockedUntil: number;

      if (typeof record === "object" && record.blockedUntil) {
        reason = record.reason;
        blockedAt = record.blockedAt;
        blockedUntil = record.blockedUntil;
      } else {
        // Backward compatibility for older values stored as a string
        reason = typeof record === "string" ? record : "IP blocked";
        // Try to read real TTL from Redis for legacy string values
        const ttl = await getTTLSeconds(blockKey);
        if (typeof ttl === "number" && ttl >= 0) {
          const nowMs = Date.now();
          blockedUntil = nowMs + ttl * 1000;
          blockedAt = blockedUntil - BLOCK_DURATION;
        } else {
          blockedUntil = Date.now() + BLOCK_DURATION;
          blockedAt = blockedUntil - BLOCK_DURATION;
        }
      }

      const now = Date.now();
      const expiresIn = Math.max(0, Math.ceil((blockedUntil - now) / 1000));

      logger.warn(`[IP Blocker] Blocked IP attempted access: ${ip}`, {
        path: req.path,
        method: req.method,
        expiresIn,
      });

      // Opportunistically disconnect any lingering sockets from this IP
      try {
        const { disconnectSocketsByIP } = await import("../socket/index.js");
        disconnectSocketsByIP(ip).catch(() => {});
      } catch {}

      return res.status(403).set("Retry-After", String(expiresIn)).json({
        success: false,
        error: "Access temporarily blocked due to suspicious activity",
        code: "IP_BLOCKED",
        expiresAt: blockedUntil,
        expiresIn,
        blockedAt,
        blockReason: reason,
      });
    }

    next();
  } catch (error) {
    // Only log if it's not a connection issue (which is already logged by cache service)
    if ((cache as any).isConnected) {
      logger.error("[IP Blocker] Error checking IP block:", error);
    }
    // Fail open - allow request if check fails
    next();
  }
}

/**
 * Record a rate limit violation for an IP
 */
export async function recordViolation(ip: string, reason: string = "rate_limit"): Promise<void> {
  try {
    // Skip IP blocking if disabled (useful for local networks with shared IP/NAT)
    if (process.env.IP_BLOCKING_ENABLED === "false") {
      return;
    }

    const violationKey = `ip:violations:${ip}`;
    const blockKey = `ip:block:${ip}`;

    // Only attempt if connected
    if (!(cache as any).isConnected) return;

    // Get current violations
    const currentViolations = (await cache.get(violationKey)) || 0;
    const violations = currentViolations + 1;

    // Update violation count with expiry
    await cache.set(violationKey, violations, { ttl: VIOLATION_WINDOW });

    logger.warn(`[IP Blocker] Violation recorded for ${ip}`, {
      violations,
      reason,
      threshold: MAX_VIOLATIONS,
    });

    // Block IP if threshold exceeded
    if (violations >= MAX_VIOLATIONS) {
      const blockedAt = Date.now();
      const blockedUntil = blockedAt + BLOCK_DURATION;
      const blockRecord: BlockRecord = {
        reason,
        blockedAt,
        blockedUntil,
      };

      await cache.set(blockKey, blockRecord, { ttl: Math.ceil(BLOCK_DURATION / 1000) });

      logger.error(`[IP Blocker] IP blocked: ${ip}`, {
        violations,
        reason,
        duration: Math.ceil(BLOCK_DURATION / 1000),
      });

      // Proactively disconnect existing WebSocket connections from this IP
      try {
        const { disconnectSocketsByIP } = await import("../socket/index.js");
        const disconnected = await disconnectSocketsByIP(ip);
        logger.warn(`[IP Blocker] Disconnected ${disconnected} active sockets for ${ip}`);
      } catch (e) {
        logger.warn(`[IP Blocker] Failed to disconnect sockets for ${ip}:`, e);
      }

      // Reset violation counter after blocking
      await cache.del(violationKey);
    }
  } catch (error) {
    logger.error("[IP Blocker] Error recording violation:", error);
  }
}

/**
 * Get block status for an IP
 */
export async function getBlockStatus(ip: string): Promise<BlockInfo> {
  try {
    const blockKey = `ip:block:${ip}`;
    const violationKey = `ip:violations:${ip}`;

    const [record, violations] = await Promise.all([cache.get(blockKey), cache.get(violationKey)]);

    if (record) {
      let expiresAt: number;
      let reason: string | undefined;

      if (typeof record === "object" && (record as BlockRecord).blockedUntil) {
        expiresAt = (record as BlockRecord).blockedUntil;
        reason = (record as BlockRecord).reason;
      } else {
        // Fallback for legacy string values: try to read TTL
        const ttl = await getTTLSeconds(blockKey);
        if (typeof ttl === "number" && ttl >= 0) {
          expiresAt = Date.now() + ttl * 1000;
        } else {
          expiresAt = Date.now() + BLOCK_DURATION;
        }
        reason = typeof record === "string" ? record : undefined;
      }

      return {
        blocked: true,
        reason,
        expiresAt,
        violations: parseInt(violations || "0"),
      };
    }

    return {
      blocked: false,
      violations: parseInt(violations || "0"),
    };
  } catch (error) {
    logger.error("[IP Blocker] Error getting block status:", error);
    return { blocked: false };
  }
}

/**
 * Manually unblock an IP (for admin use)
 */
export async function unblockIP(ip: string): Promise<boolean> {
  try {
    const blockKey = `ip:block:${ip}`;
    const violationKey = `ip:violations:${ip}`;

    await Promise.all([cache.del(blockKey), cache.del(violationKey)]);

    logger.info(`[IP Blocker] IP unblocked: ${ip}`);
    return true;
  } catch (error) {
    logger.error("[IP Blocker] Error unblocking IP:", error);
    return false;
  }
}

/**
 * Middleware to record violations on rate limit errors
 */
export function recordViolationOnError(
  err: any,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (err.status === 429 || err.statusCode === 429) {
    const ip = getClientIP(req);
    recordViolation(ip, "rate_limit_exceeded").catch((error) => {
      logger.error("[IP Blocker] Failed to record violation:", error);
    });
  }
  next(err);
}

export default {
  checkIPBlock,
  recordViolation,
  getBlockStatus,
  unblockIP,
  recordViolationOnError,
};
