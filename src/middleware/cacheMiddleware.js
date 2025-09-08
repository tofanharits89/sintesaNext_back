import etag from "etag";
import logger from "../config/logger.js";

/**
 * Cache middleware for static API responses
 * Provides ETag support and appropriate cache headers
 */

/**
 * Generate ETag for response data
 * @param {*} data - Response data to generate ETag for
 * @returns {string} ETag value
 */
const generateETag = (data) => {
  try {
    const content = typeof data === "string" ? data : JSON.stringify(data);
    return etag(content, { weak: true });
  } catch (error) {
    logger.error("Error generating ETag:", error);
    return null;
  }
};

/**
 * Cache control middleware for different response types
 * @param {Object} options - Cache configuration options
 * @param {number} options.maxAge - Cache max age in seconds
 * @param {boolean} options.private - Whether cache is private
 * @param {boolean} options.noCache - Whether to disable caching
 * @param {boolean} options.mustRevalidate - Whether to force revalidation
 * @param {boolean} options.etag - Whether to generate ETag
 * @returns {Function} Express middleware function
 */
export const cacheControl = (options = {}) => {
  return (req, res, next) => {
    console.log(`Cache middleware called for ${req.url} with options:`, options);

    // Handle conditional requests (If-None-Match)
    const ifNoneMatch = req.get("If-None-Match");
    if (ifNoneMatch && options.etag !== false) {
      // Store the If-None-Match value for later comparison
      req.ifNoneMatch = ifNoneMatch;
    }

    // Set Cache-Control header immediately
    if (options.noCache) {
      // For no-cache scenarios, set explicit no-cache headers
      res.set("Cache-Control", "no-cache, no-store, must-revalidate");
      res.set("Pragma", "no-cache");
      res.set("Expires", "0");
    } else if (options.maxAge !== undefined) {
      const cacheDirectives = [];

      if (options.private) {
        cacheDirectives.push("private");
      } else {
        cacheDirectives.push("public");
      }

      cacheDirectives.push(`max-age=${options.maxAge}`);

      if (options.mustRevalidate) {
        cacheDirectives.push("must-revalidate");
      }

      if (options.staleWhileRevalidate) {
        cacheDirectives.push(`stale-while-revalidate=${options.staleWhileRevalidate}`);
      }

      if (options.staleIfError) {
        cacheDirectives.push(`stale-if-error=${options.staleIfError}`);
      }

      res.set("Cache-Control", cacheDirectives.join(", "));
    }

    // Store original res.json method
    const originalJson = res.json;

    // Override res.json to add ETag
    res.json = function (data) {
      // Generate and set ETag
      const etag = generateETag(JSON.stringify(data));
      this.set("ETag", etag);

      console.log(`Setting ETag: ${etag} and Cache-Control: ${this.get("Cache-Control")}`);

      // Check for conditional request (If-None-Match)
      if (req.ifNoneMatch && req.ifNoneMatch === etag) {
        console.log(`ETag match found, returning 304 Not Modified`);
        return this.status(304).end();
      }

      // Call original json method
      return originalJson.call(this, data);
    };

    next();
  };
};

/**
 * Predefined cache configurations for common use cases
 */
// Helper: seconds until next 07:05 Asia/Jakarta (which is 00:05 UTC)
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
  // Convert to Jakarta (+07:00) for display by adding 7 hours
  const jakarta = new Date(todayMidnightUtc.getTime() + 7 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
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
  // Static content that rarely changes (1 hour)
  static: {
    maxAge: 3600,
    private: false,
    etag: true,
    staleWhileRevalidate: 86400, // 1 day
  },

  // API responses that change frequently (5 minutes)
  api: {
    maxAge: 300,
    private: true,
    etag: true,
    mustRevalidate: true,
  },

  // Health checks and status endpoints (30 seconds)
  health: {
    maxAge: 30,
    private: false,
    etag: true,
  },

  // User-specific data (1 minute)
  user: {
    maxAge: 60,
    private: true,
    etag: true,
    mustRevalidate: true,
  },

  // No cache for sensitive data
  noCache: {
    noCache: true,
    etag: false,
  },

  // Long-term cache for immutable data (1 year)
  immutable: {
    maxAge: 31536000, // 1 year
    private: false,
    etag: true,
    staleWhileRevalidate: 86400,
  },

  // Daily cache for authenticated, read-mostly dashboard data
  dailyPrivate: {
    maxAge: 86400, // 1 day
    private: true,
    etag: true,
    staleWhileRevalidate: 3600, // let clients use stale for 1h while revalidating
    staleIfError: 86400, // allow stale for a day on errors
  },
};

export const dailyPrivateCache = () => cacheControl(cacheConfigs.dailyPrivate);

/**
 * Convenience middleware functions for common cache patterns
 */
export const staticCache = () => cacheControl(cacheConfigs.static);
export const apiCache = () => cacheControl(cacheConfigs.api);
export const healthCache = () => cacheControl(cacheConfigs.health);
export const userCache = () => cacheControl(cacheConfigs.user);
export const noCache = () => cacheControl(cacheConfigs.noCache);
export const immutableCache = () => cacheControl(cacheConfigs.immutable);

// Dynamic daily private cache aligned to 07:05 Asia/Jakarta
export const dailyPrivateAlignedCache = () => {
  return (req, res, next) => {
    const maxAge = secondsUntilNextJakartaRollover(5);
    // Attach helpful headers for the frontend
    res.set("X-As-Of-Jakarta", lastAsOfJakartaIso());
    res.set("X-Cache-Expires-At-UTC", nextRolloverUtcIso(5));
    res.set("X-Cache-MaxAge", String(maxAge));
    // Delegate to cacheControl to set Cache-Control and handle ETag/304
    return cacheControl({
      ...cacheConfigs.dailyPrivate,
      mustRevalidate: true,
      maxAge,
    })(req, res, next);
  };
};

/**
 * Cache invalidation helper
 * @param {string} pattern - URL pattern to invalidate
 * @returns {Function} Middleware to clear cache headers
 */
export const invalidateCache = (pattern) => {
  return (req, res, next) => {
    if (req.url.match(pattern)) {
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
