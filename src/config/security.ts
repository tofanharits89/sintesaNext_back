import helmet from "helmet";

/**
 * Base Helmet Configuration
 * Provides comprehensive security headers for the backend API
 */
export function baseHelmet() {
  const isProduction = process.env.NODE_ENV === 'production';
  const isDevelopment = process.env.NODE_ENV === 'development';
  
  return helmet({
    // Cross-Origin Resource Policy
    crossOriginResourcePolicy: { policy: "cross-origin" },
    
    // Strict Transport Security (HSTS) - Force HTTPS
    strictTransportSecurity: isProduction ? {
      maxAge: 31536000, // 1 year
      includeSubDomains: true,
      preload: true,
    } : false,
    
    // X-Content-Type-Options - Prevent MIME sniffing
    noSniff: true,
    
    // X-Frame-Options - Prevent clickjacking
    frameguard: {
      action: 'deny',
    },
    
    // X-XSS-Protection - Legacy XSS protection
    xssFilter: true,
    
    // Referrer-Policy - Control referrer information
    referrerPolicy: {
      policy: 'strict-origin-when-cross-origin',
    },
    
    // Hide X-Powered-By header
    hidePoweredBy: true,
    
    // DNS Prefetch Control
    dnsPrefetchControl: {
      allow: false,
    },
    
    // Download Options for IE8+
    ieNoOpen: true,
    
    // Permissions Policy (formerly Feature Policy)
    permittedCrossDomainPolicies: {
      permittedPolicies: 'none',
    },
  });
}

/**
 * Helmet with Enhanced Content Security Policy
 * Used for endpoints that serve HTML or need stricter CSP
 */
export function helmetWithCSP() {
  const isProduction = process.env.NODE_ENV === 'production';
  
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

  const connectSrc = Array.from(new Set([
    "'self'", 
    ...origins, 
    ...wsOrigins, 
    ...(isProduction ? [] : devDefaults)
  ]));

  return helmet({
    // All base security headers
    crossOriginResourcePolicy: { policy: "cross-origin" },
    strictTransportSecurity: isProduction ? {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true,
    } : false,
    noSniff: true,
    frameguard: { action: 'deny' },
    xssFilter: true,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hidePoweredBy: true,
    dnsPrefetchControl: { allow: false },
    ieNoOpen: true,
    permittedCrossDomainPolicies: { permittedPolicies: 'none' },
    
    // Enhanced Content Security Policy
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"], // unsafe-inline needed for some frameworks
        imgSrc: ["'self'", "data:", "https:"],
        fontSrc: ["'self'", "https:", "data:"],
        connectSrc,
        mediaSrc: ["'self'"],
        objectSrc: ["'none'"],
        childSrc: ["'self'"],
        frameSrc: ["'none'"],
        frameAncestors: ["'none'"], // Stricter than X-Frame-Options
        formAction: ["'self'"],
        baseUri: ["'self'"],
        manifestSrc: ["'self'"],
        workerSrc: ["'self'", "blob:"],
        ...(isProduction ? { upgradeInsecureRequests: [] } : {}),
      },
      reportOnly: false, // Set to true to test CSP without enforcing
    },
  });
}

/**
 * Get security headers as plain object (for manual application)
 */
export function getSecurityHeaders(): Record<string, string> {
  const isProduction = process.env.NODE_ENV === 'production';
  
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'X-XSS-Protection': '1; mode=block',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-DNS-Prefetch-Control': 'off',
    'X-Download-Options': 'noopen',
    'X-Permitted-Cross-Domain-Policies': 'none',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=(), payment=(), usb=()',
  };
  
  if (isProduction) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains; preload';
  }
  
  return headers;
}
