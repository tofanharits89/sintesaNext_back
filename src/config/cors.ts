import type { CorsOptions } from "cors";
import { config } from "./index.js";

function parseAllowlist(): string[] {
  const envList = config.cors.origins;
  const fromEnv = [process.env.FRONTEND_URL, process.env.FRONTEND_URL_ALT].filter(
    Boolean,
  ) as string[];
  // Known local dev defaults
  const defaults = ["http://localhost:3000", "http://localhost:3001"];
  return Array.from(new Set([...envList, ...fromEnv, ...defaults]));
}

function isLocalhost(url: string): boolean {
  try {
    const u = new URL(url);
    const hostMatch = ["localhost", "127.0.0.1"].includes(u.hostname);
    // Allow any port for localhost development
    return hostMatch;
  } catch {
    return false;
  }
}

function isPrivateNetwork(url: string): boolean {
  try {
    const u = new URL(url);
    const hostname = u.hostname;

    // Allow private network ranges (RFC 1918)
    // 10.0.0.0 - 10.255.255.255
    // 172.16.0.0 - 172.31.255.255
    // 192.168.0.0 - 192.168.255.255
    const privateRanges = [
      /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/,
      /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/,
      /^192\.168\.\d{1,3}\.\d{1,3}$/,
    ];

    return privateRanges.some(range => range.test(hostname));
  } catch {
    return false;
  }
}

export function buildCorsOptions(): CorsOptions {
  const NODE_ENV = process.env.NODE_ENV || "development";
  const allowlist = parseAllowlist();

  // Allow private network access in production for office/internal use
  const ALLOW_PRIVATE_NETWORK = process.env.CORS_ALLOW_PRIVATE_NETWORK === "true";

  const options: CorsOptions = {
    origin: (origin, callback) => {
      // Allow requests with no origin (like curl and server-to-server)
      if (!origin) return callback(null, true);

      // Check explicit allowlist first
      if (allowlist.includes(origin)) {
        return callback(null, true);
      }

      // Allow localhost in non-production
      if (NODE_ENV !== "production" && isLocalhost(origin)) {
        return callback(null, true);
      }

      // Allow private network IPs if enabled (for office/internal deployments)
      if (ALLOW_PRIVATE_NETWORK && isPrivateNetwork(origin)) {
        return callback(null, true);
      }

      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-CSRF-Token",
      "x-csrf-token",
      "X-XSRF-TOKEN",
      "x-xsrf-token",
      "X-Debug-Trace",
      "x-debug-trace",
      "X-Debug-Source",
      "x-debug-source",
      "X-Request-Id",
      "x-request-id",
      "X-Correlation-Id",
      "x-correlation-id",
    ],
    exposedHeaders: ["X-Total-Count"],
  };

  return options;
}

export type { CorsOptions };
