/**
 * Redis-backed Request Cache Middleware
 * Simplified version using the new cache utility
 */

import crypto from "crypto";
import type { Request, Response, NextFunction } from "express";
import { cache } from "../services/infrastructure/cache/cache.js";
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
    // Do NOT cache any auth endpoints. Caching pre-login responses (e.g. /auth/validate)
    // can cause stale 401s after login and break the flow (redirect loops, socket drops).
    // Keep explicit exclusions for other sensitive paths as well.
    skipPaths = [
      "/auth",            // blanket skip for all auth routes (validate, me, login, logout, etc.)
      "/users",
      "/saved-queries",
      "/monitoring",     // monitoring endpoints must reflect real-time data
      "/ikpa",           // IKPA monitoring data must reflect the latest updates immediately
      "/monev-kkp",      // skip global cache, use internal controller cache for dashboard only
      "/satudja-proxy",  // binary proxy (PDF/HTML) — Buffer serialization breaks on cache hit
      "/dispensasi",     // dispensasi data changes frequently and must reflect updates immediately
      "/blokir",         // blokir data changes frequently and must reflect updates immediately
      "/notifications",  // real-time notifications
      "/messaging",      // real-time messaging
      "/rag",            // RAG AI chat widget
      "/whatsapp",       // real-time whatsapp integration
      "/monev-pnbp",     // PNBP data must reflect updates immediately
      "/mbg",            // MBG data must reflect updates immediately
      "/profile",        // user profile changes
      "/weekly",         // weekly report edits
    ],
    skipMethods = ["POST", "PUT", "PATCH", "DELETE"],
  } = options;

  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Allow callers to bypass cache explicitly for freshness (e.g., refresh buttons)
      const bypass = String(req.headers['x-bypass-cache'] || '').toLowerCase();
      if (bypass === '1' || bypass === 'true' || bypass === 'yes') {
        try { res.set('X-Cache-Bypass', '1'); } catch {}
        return next();
      }
      if (skipMethods.includes(req.method)) return next();
      
      // Path-based exclusions
      if (skipPaths.some((p) => req.path.includes(p))) {
        // Special allowance: we want to cache ONLY the dashboard endpoints for monev-kkp
        // to keep it performant while ensuring reports are fresh.
        if (req.path.includes("/monev-kkp")) {
          const isDashboard = 
            req.path.endsWith("/dashboard") || 
            req.path.endsWith("/sankey-data");
          if (!isDashboard) return next();
        } else {
          return next();
        }
      }

      // Do not cache real-time analytics endpoints by default
      if (
        req.path.includes('/analytics/login-history') ||
        req.path.includes('/analytics/login-stats') ||
        req.path.includes('/analytics/menu-usage')
      ) return next();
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
