import type { CorsOptions } from "cors";

function parseAllowlist(): string[] {
  const envList = (process.env.CORS_ALLOWLIST || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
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

export function buildCorsOptions(): CorsOptions {
  const NODE_ENV = process.env.NODE_ENV || "development";
  const allowlist = parseAllowlist();

  const options: CorsOptions = {
    origin: (origin, callback) => {
      // Allow requests with no origin (like curl and server-to-server)
      if (!origin) return callback(null, true);

      if (
        allowlist.includes(origin) ||
        (NODE_ENV !== "production" && isLocalhost(origin))
      ) {
        return callback(null, true);
      }

      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-CSRF-Token",
      "x-csrf-token",
      "X-XSRF-TOKEN",
      "x-xsrf-token",
    ],
    exposedHeaders: ["X-Total-Count"],
  };

  return options;
}

export type { CorsOptions };
