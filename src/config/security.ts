import helmet from "helmet";

// Base helmet used in app.ts (no CSP there originally)
export function baseHelmet() {
  return helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  });
}

// Helmet with CSP used in server.ts originally
export function helmetWithCSP() {
  // Build connectSrc allowlist including ws/wss for Socket.IO
  const origins = [
    "'self'",
    process.env.FRONTEND_URL,
    process.env.FRONTEND_URL_ALT,
    process.env.API_ORIGIN,
  ].filter(Boolean) as string[];

  // For each http(s) origin, add corresponding ws(s)
  const wsOrigins: string[] = [];
  for (const o of origins) {
    try {
      const u = new URL(o);
      if (u.protocol === "http:") wsOrigins.push(`ws://${u.host}`);
      if (u.protocol === "https:") wsOrigins.push(`wss://${u.host}`);
    } catch {}
  }

  // Local dev defaults
  const devDefaults = [
    "http://localhost:3000",
    "http://localhost:3001",
    "http://localhost:88",
    "ws://localhost:3000",
    "ws://localhost:3001",
    "ws://localhost:88",
  ];

  const connectSrc = Array.from(new Set(["'self'", ...origins, ...wsOrigins, ...(process.env.NODE_ENV !== 'production' ? devDefaults : [])]));

  return helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'", "data:"],
        fontSrc: ["'self'", "https:", "data:"],
        connectSrc,
        mediaSrc: ["'self'"],
        objectSrc: ["'none'"],
        childSrc: ["'self'"],
        frameSrc: ["'self'"],
        frameAncestors: [
          "'self'",
          process.env.FRONTEND_URL || "http://localhost:3000",
        ],
        formAction: ["'self'"],
        upgradeInsecureRequests: [],
      },
    },
  });
}
