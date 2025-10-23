/**
 * Redis-backed Request Cache Middleware
 * Simplified version using the new cache utility
 */

import crypto from "crypto";
import type { Request, Response, NextFunction } from "express";
import { cache } from "../services/cache.js";
import logger from "../config/logger.js";
import { DEFAULT_TTLS } from "../config/cache.js";

interface CachedResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  createdAt: number;
}

interface Options {
  defaultTTL?: number;
  varyHeaders?: string[];
  skipPaths?: string[];
  skipMethods?: string[];
}

function md5(str: string) {
  return crypto.createHash("md5").update(str).digest("hex");
}

function buildKey(req: Request, varyHeaders: string[] = []): string {
  const userId = (req as any).user?.id || "anonymous";
  const base = {
    method: req.method,
    url: req.originalUrl,
    userId,
    vary: Object.fromEntries(
      varyHeaders.map((h) => [h.toLowerCase(), String(req.headers[h.toLowerCase()] || "")]),
    ),
  } as const;
  const digest = md5(JSON.stringify(base));
  const pathPart = req.path || "/";
  return `reqcache:${req.method}:${pathPart}:${digest}`;
}

async function getCached(key: string): Promise<CachedResponse | null> {
  try {
    return (await cache.get(key)) as CachedResponse | null;
  } catch (e: any) {
    logger.error("[RequestCache] get error:", e.message);
    return null;
  }
}

async function setCached(key: string, data: CachedResponse, ttlSeconds: number): Promise<void> {
  try {
    await cache.set(key, data, { ttl: ttlSeconds });
  } catch (e: any) {
    logger.error("[RequestCache] set error:", e.message);
  }
}

export function redisRequestCache(options: Options = {}) {
  const {
    defaultTTL = DEFAULT_TTLS.requestCache,
    varyHeaders = ["Accept", "Accept-Language", "Authorization"],
    skipPaths = [
      "/auth/login", 
      "/auth/logout", 
      "/auth/refresh", 
      "/users", 
      "/saved-queries",
      "/monitoring", // Skip all monitoring endpoints - they need real-time data
    ],
    skipMethods = ["POST", "PUT", "PATCH", "DELETE"],
  } = options;

  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (skipMethods.includes(req.method)) return next();
      if (skipPaths.some((p) => req.path.includes(p))) return next();
      if (req.method !== "GET") return next();

      // Add Vary headers
      try {
        res.set("Vary", varyHeaders.join(", "));
      } catch {}

      const key = buildKey(req, varyHeaders);
      const cached = await getCached(key);

      if (cached) {
        try {
          if (cached.headers) res.set(cached.headers);
        } catch {}
        try {
          res.set("X-Cache", "HIT");
          res.set("X-Cache-Key", key.split(":").slice(-1)[0].slice(0, 8));
        } catch {}
        return res.status(cached.statusCode).send(cached.body);
      }

      // Cache miss - wrap send/json
      const origJson = res.json.bind(res);
      const origSend = res.send.bind(res);

      const writeCache = async (payloadStr: string) => {
        const statusCode = res.statusCode || 200;
        const headers: Record<string, string> = {
          "content-type": (res.getHeader("content-type") as string) || "application/json",
        };
        const record: CachedResponse = {
          statusCode,
          headers,
          body: payloadStr,
          createdAt: Date.now(),
        };
        await setCached(key, record, defaultTTL);
        try {
          res.set("X-Cache", "MISS");
          res.set("X-Cache-Key", key.split(":").slice(-1)[0].slice(0, 8));
        } catch {}
      };

      // Override res.json
      res.json = (data: any) => {
        try {
          writeCache(JSON.stringify(data)).catch(() => {});
        } catch {}
        return origJson(data);
      };

      // Override res.send
      res.send = (body?: any) => {
        try {
          const str = typeof body === "string" ? body : JSON.stringify(body);
          writeCache(str).catch(() => {});
        } catch {}
        return origSend(body);
      };

      return next();
    } catch (e) {
      logger.error("[RequestCache] middleware error:", (e as any).message);
      return next();
    }
  };
}

export default redisRequestCache;
