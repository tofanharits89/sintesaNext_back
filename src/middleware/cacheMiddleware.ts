import etag from "etag";
import logger from "../config/logger.js";

// Basic shape for cache options
type CacheOptions = {
  maxAge?: number;
  private?: boolean;
  noCache?: boolean;
  mustRevalidate?: boolean;
  etag?: boolean;
  staleWhileRevalidate?: number;
  staleIfError?: number;
};

const generateETag = (data: any): string | null => {
  try {
    const content = typeof data === "string" ? data : JSON.stringify(data);
    return etag(content, { weak: true });
  } catch (error) {
    logger.error("Error generating ETag:", error);
    return null;
  }
};

export const cacheControl = (options: CacheOptions = {}) => {
  return (req: any, res: any, next: any) => {
    if (process.env.NODE_ENV === 'development') {
      logger.debug(`Cache middleware called for ${req.url}`, { options });
    }

    const ifNoneMatch = req.get?.("If-None-Match");
    if (ifNoneMatch && options.etag !== false) {
      (req as any).ifNoneMatch = ifNoneMatch;
    }

    if (options.noCache) {
      res.set("Cache-Control", "no-cache, no-store, must-revalidate");
      res.set("Pragma", "no-cache");
      res.set("Expires", "0");
    } else if (options.maxAge !== undefined) {
      const cacheDirectives: string[] = [];
      if (options.private) {
        cacheDirectives.push("private");
      } else {
        cacheDirectives.push("public");
      }
      cacheDirectives.push(`max-age=${options.maxAge}`);
      if (options.mustRevalidate) cacheDirectives.push("must-revalidate");
      if (options.staleWhileRevalidate)
        cacheDirectives.push(`stale-while-revalidate=${options.staleWhileRevalidate}`);
      if (options.staleIfError) cacheDirectives.push(`stale-if-error=${options.staleIfError}`);
      res.set("Cache-Control", cacheDirectives.join(", "));
    }

    const originalJson = res.json;

    res.json = function (data: any) {
      const tag = generateETag(JSON.stringify(data));
      if (tag) this.set("ETag", tag);
      if (process.env.NODE_ENV === 'development') {
        logger.debug(`Setting ETag: ${tag} and Cache-Control: ${this.get("Cache-Control")}`);
      }
      if ((req as any).ifNoneMatch && (req as any).ifNoneMatch === tag) {
        if (process.env.NODE_ENV === 'development') {
          logger.debug(`ETag match found, returning 304 Not Modified`);
        }
        return this.status(304).end();
      }
      return originalJson.call(this, data);
    };

    next();
  };
};

// Helper: seconds until next 07:05 Asia/Jakarta (00:05 UTC)
const secondsUntilNextJakartaRollover = (bufferMinutes = 5) => {
  const now = new Date();
  const today005Utc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, bufferMinutes, 0, 0),
  );
  const next = now < today005Utc ? today005Utc : new Date(today005Utc.getTime() + 24 * 3600 * 1000);
  return Math.max(60, Math.floor((next.getTime() - now.getTime()) / 1000));
};

// Helper: ISO string for last 07:00 Asia/Jakarta (00:00 UTC of today)
const lastAsOfJakartaIso = () => {
  const now = new Date();
  const todayMidnightUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0),
  );
  const jakarta = new Date(todayMidnightUtc.getTime() + 7 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const y = jakarta.getUTCFullYear();
  const m = pad(jakarta.getUTCMonth() + 1);
  const d = pad(jakarta.getUTCDate());
  const hh = pad(jakarta.getUTCHours());
  const mm = pad(jakarta.getUTCMinutes());
  const ss = pad(jakarta.getUTCSeconds());
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}+07:00`;
};

// Helper: next rollover at 07:05 Asia/Jakarta in UTC ISO
const nextRolloverUtcIso = (bufferMinutes = 5) => {
  const now = new Date();
  const today005Utc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, bufferMinutes, 0, 0),
  );
  const next = now < today005Utc ? today005Utc : new Date(today005Utc.getTime() + 24 * 3600 * 1000);
  return next.toISOString();
};

export const cacheConfigs = {
  static: { maxAge: 3600, private: false, etag: true, staleWhileRevalidate: 86400 },
  api: { maxAge: 300, private: true, etag: true, mustRevalidate: true },
  health: { maxAge: 30, private: false, etag: true },
  user: { maxAge: 60, private: true, etag: true, mustRevalidate: true },
  noCache: { noCache: true, etag: false },
  immutable: { maxAge: 31536000, private: false, etag: true, staleWhileRevalidate: 86400 },
  dailyPrivate: { maxAge: 86400, private: true, etag: true, staleWhileRevalidate: 3600, staleIfError: 86400 },
};

export const dailyPrivateCache = () => cacheControl(cacheConfigs.dailyPrivate);

export const staticCache = () => cacheControl(cacheConfigs.static);
export const apiCache = () => cacheControl(cacheConfigs.api);
export const healthCache = () => cacheControl(cacheConfigs.health);
export const userCache = () => cacheControl(cacheConfigs.user);
export const noCache = () => cacheControl(cacheConfigs.noCache);
export const immutableCache = () => cacheControl(cacheConfigs.immutable);

export const dailyPrivateAlignedCache = () => {
  return (req: any, res: any, next: any) => {
    const maxAge = secondsUntilNextJakartaRollover(5);
    res.set("X-As-Of-Jakarta", lastAsOfJakartaIso());
    res.set("X-Cache-Expires-At-UTC", nextRolloverUtcIso(5));
    res.set("X-Cache-MaxAge", String(maxAge));
    return cacheControl({ ...cacheConfigs.dailyPrivate, mustRevalidate: true, maxAge })(req, res, next);
  };
};

export const invalidateCache = (pattern: RegExp | string) => {
  const regex = typeof pattern === "string" ? new RegExp(pattern) : pattern;
  return (req: any, res: any, next: any) => {
    if (regex.test(req.url)) {
      res.set("Cache-Control", "no-cache, no-store, must-revalidate");
      res.set("Pragma", "no-cache");
      res.set("Expires", "0");
    }
    next();
  };
};

export default {
  cacheControl,
  cacheConfigs,
  staticCache,
  apiCache,
  healthCache,
  userCache,
  noCache,
  immutableCache,
  dailyPrivateCache,
  invalidateCache,
};

