/**
 * Canonical JWT utility: unified functions and error taxonomy.
 * Replaces jwt-optimized.js and token-validator.js
 * 
 * Updated for enterprise-grade security:
 * - 30-minute access tokens (configurable)
 * - Sliding refresh window support
 * - Secret rotation support
 */

import jwt from "jsonwebtoken";
import { promisify } from "util";
import { sessionConfig, getSessionConfigForRole } from "../config/sessionConfig.js";

const jwtVerifyAsync = promisify(jwt.verify as any) as (
  token: string,
  secret: jwt.Secret,
  options?: jwt.VerifyOptions
) => Promise<any>;
const jwtSignAsync = promisify(jwt.sign as any) as (
  payload: string | object | Buffer,
  secret: jwt.Secret,
  options?: jwt.SignOptions
) => Promise<string>;

export const JWT_ERROR_TYPES = {
  MISSING_TOKEN: "MISSING_TOKEN",
  EXPIRED: "EXPIRED",
  INVALID: "INVALID",
  MALFORMED: "MALFORMED",
  INVALID_SIGNATURE: "INVALID_SIGNATURE",
  INVALID_ISSUER: "INVALID_ISSUER",
  INVALID_AUDIENCE: "INVALID_AUDIENCE",
} as const;

export type JwtErrorType = keyof typeof JWT_ERROR_TYPES;

// Token extraction helpers (header, cookies only - query parameters disabled for security)
export function extractHttpToken(req: any): { token: string | null; source: "header" | "cookie" | null } {
  const authHeader = req.headers?.authorization as string | undefined;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    return { token: authHeader.substring(7), source: "header" };
  }
  const cookieToken = req.cookies?.accessToken as string | undefined;
  if (cookieToken) {
    return { token: cookieToken, source: "cookie" };
  }
  // Query parameter tokens completely disabled for security (prevents token leakage)
  // Tokens should only be sent via Authorization header or httpOnly cookies
  return { token: null, source: null };
}

// Utility: parse durations like '15m', '8h', '7d' to milliseconds
function durationToMs(str: unknown): number {
  if (!str || typeof str !== "string") return 0;
  const m = str.match(/^\s*(\d+)\s*([smhd])\s*$/i);
  if (!m) return parseInt(str, 10) || 0;
  const n = parseInt(m[1], 10);
  const unit = m[2].toLowerCase();
  const map: Record<string, number> = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  return n * map[unit];
}

export class JWTError extends Error {
  type: string;
  details: any;
  constructor(type: string, message: string, details: any = {}) {
    super(message);
    this.name = "JWTError";
    this.type = type;
    this.details = details;
  }
}

// Lazy config getter to ensure environment variables are loaded first
const getConfig = () => ({
  ACCESS_SECRET: process.env.JWT_SECRET as jwt.Secret,
  REFRESH_SECRET: process.env.JWT_REFRESH_SECRET as jwt.Secret,
  ISSUER: process.env.JWT_ISSUER || "sintesa-backend",
  AUDIENCE: process.env.JWT_AUDIENCE || "sintesa-frontend",
  // Use enterprise-grade session config: 30 minutes access, 7 days refresh
  ACCESS_EXPIRY: process.env.JWT_EXPIRES_IN || `${sessionConfig.accessTokenTTL}s`,
  REFRESH_EXPIRY: process.env.JWT_REFRESH_EXPIRES_IN || `${sessionConfig.refreshTokenTTL}s`,
});

// Use getter for CONFIG to always get fresh values
const CONFIG = new Proxy({} as any, {
  get(target, prop) {
    const config = getConfig();
    return config[prop as keyof ReturnType<typeof getConfig>];
  }
});

// ENTERPRISE BEST PRACTICE: Validate JWT secrets on startup
// Minimum 256-bit (32 characters) for cryptographic security
const validateJWTSecrets = () => {
  const errors: string[] = [];
  
  if (!CONFIG.ACCESS_SECRET) {
    errors.push("JWT_SECRET is not configured");
  } else if (typeof CONFIG.ACCESS_SECRET === 'string' && CONFIG.ACCESS_SECRET.length < 32) {
    errors.push(`JWT_SECRET is too short (${CONFIG.ACCESS_SECRET.length} chars). Minimum 32 characters required for security.`);
  }
  
  if (!CONFIG.REFRESH_SECRET) {
    errors.push("JWT_REFRESH_SECRET is not configured");
  } else if (typeof CONFIG.REFRESH_SECRET === 'string' && CONFIG.REFRESH_SECRET.length < 32) {
    errors.push(`JWT_REFRESH_SECRET is too short (${CONFIG.REFRESH_SECRET.length} chars). Minimum 32 characters required for security.`);
  }
  
  if (CONFIG.ACCESS_SECRET === CONFIG.REFRESH_SECRET) {
    errors.push("JWT_SECRET and JWT_REFRESH_SECRET must be different for security");
  }
  
  if (errors.length > 0) {
    const errorMessage = `JWT Configuration Errors:\n${errors.map(e => `  - ${e}`).join('\n')}`;
    if (process.env.NODE_ENV === "production") {
      throw new Error(errorMessage);
    } else {
      console.warn(`⚠️  WARNING: ${errorMessage}`);
      console.warn("⚠️  Using weak secrets in development. DO NOT use in production!");
    }
  }
};

// Validate secrets on module load
validateJWTSecrets();

export const ACCESS_EXPIRY_MS = durationToMs(CONFIG.ACCESS_EXPIRY);
export const REFRESH_EXPIRY_MS = durationToMs(CONFIG.REFRESH_EXPIRY);

export async function generateAccessToken(
  user: { 
    id: string | number; 
    username: string; 
    role?: string; 
    fingerprint?: string; 
    fpr?: string; 
  },
  options?: { rememberMe?: boolean }
): Promise<{ token: string; expiresIn: string; }> {
  try {
    const userRole = (user.role || "lainnya") as any;
    
    // Get role-based timeout or use default
    const roleConfig = getSessionConfigForRole(userRole);
    let expirySeconds = roleConfig?.accessTokenTTL || sessionConfig.accessTokenTTL;
    
    // Apply remember me if requested
    if (options?.rememberMe && sessionConfig.rememberMe.enabled) {
      expirySeconds = Math.max(expirySeconds, 60 * 60); // At least 1 hour for remember me
    }
    
    // Get token version for user (race condition fix)
    let version = 1;
    try {
      const { getTokenVersioningService } = await import("../modules/auth/services/token-versioning.service.js");
      const versioningService = getTokenVersioningService();
      version = await versioningService.getCurrentVersion(String(user.id));
    } catch (versionError: any) {
      // If versioning service not available, continue with version 1
      // This ensures backward compatibility during migration
    }
    
    const payload: any = {
      userId: user.id,
      username: user.username,
      role: user.role || "user",
      version, // Add token version for invalidation support
      ...(user.fingerprint || user.fpr ? { fpr: user.fingerprint || user.fpr } : {}),
    };
    
    const token = await jwtSignAsync(payload, CONFIG.ACCESS_SECRET, {
      issuer: CONFIG.ISSUER,
      audience: CONFIG.AUDIENCE,
      expiresIn: `${expirySeconds}s`,
      algorithm: "HS256",
    });
    
    return { token, expiresIn: `${expirySeconds}s` };
  } catch (err: any) {
    throw new JWTError(JWT_ERROR_TYPES.INVALID, `Failed to generate access token: ${err.message}`);
  }
}

export async function generateRefreshToken(
  user: { 
    id: string | number; 
    role?: string; 
    fingerprint?: string; 
    fpr?: string; 
  },
  options?: { rememberMe?: boolean }
): Promise<{ token: string; expiresIn: string; }> {
  try {
    const userRole = (user.role || "lainnya") as any;
    
    // Get role-based timeout or use default
    const roleConfig = getSessionConfigForRole(userRole);
    let expirySeconds = roleConfig?.refreshTokenTTL || sessionConfig.refreshTokenTTL;
    
    // Apply remember me if requested (extended refresh token)
    if (options?.rememberMe && sessionConfig.rememberMe.enabled) {
      expirySeconds = sessionConfig.rememberMe.refreshTokenTTL;
    }
    
    // Get token version for user (race condition fix)
    let version = 1;
    try {
      const { getTokenVersioningService } = await import("../modules/auth/services/token-versioning.service.js");
      const versioningService = getTokenVersioningService();
      version = await versioningService.getCurrentVersion(String(user.id));
    } catch (versionError: any) {
      // If versioning service not available, continue with version 1
      // This ensures backward compatibility during migration
    }
    
    const payload: any = {
      userId: user.id,
      type: "refresh",
      role: user.role,
      version, // Add token version for invalidation support
      ...(user.fingerprint || user.fpr ? { fpr: user.fingerprint || user.fpr } : {}),
    };
    
    const token = await jwtSignAsync(payload, CONFIG.REFRESH_SECRET, {
      issuer: CONFIG.ISSUER,
      audience: CONFIG.AUDIENCE,
      expiresIn: `${expirySeconds}s`,
      algorithm: "HS256",
    });
    
    return { token, expiresIn: `${expirySeconds}s` };
  } catch (err: any) {
    throw new JWTError(JWT_ERROR_TYPES.INVALID, `Failed to generate refresh token: ${err.message}`);
  }
}

export async function verifyAccessToken(token: string): Promise<{ valid: true; payload: any; user: { id: any; username: any; role: string } }>
export async function verifyAccessToken(token: string): Promise<never>
export async function verifyAccessToken(token: string): Promise<any> {
  try {
    if (!token || typeof token !== "string") {
      throw new JWTError(JWT_ERROR_TYPES.MISSING_TOKEN, "Token is missing or invalid");
    }
    const decoded: any = await jwtVerifyAsync(token, CONFIG.ACCESS_SECRET, {
      issuer: CONFIG.ISSUER,
      audience: CONFIG.AUDIENCE,
      algorithms: ["HS256"],
    });
    if (!decoded.userId || !decoded.username) {
      throw new JWTError(JWT_ERROR_TYPES.INVALID, "Token missing required claims");
    }
    return {
      valid: true as const,
      payload: decoded,
      user: {
        id: decoded.userId,
        username: decoded.username,
        role: decoded.role || "user",
      },
    };
  } catch (error: any) {
    if (error instanceof JWTError) throw error;
    let type = JWT_ERROR_TYPES.INVALID as string;
    if (error?.name === "TokenExpiredError") type = JWT_ERROR_TYPES.EXPIRED;
    if (error?.name === "JsonWebTokenError") type = JWT_ERROR_TYPES.MALFORMED;
    throw new JWTError(type, error?.message, { originalError: error?.message });
  }
}

export async function verifyRefreshToken(token: string): Promise<{ valid: true; payload: any; userId: any }>
export async function verifyRefreshToken(token: string): Promise<never>
export async function verifyRefreshToken(token: string): Promise<any> {
  try {
    if (!token || typeof token !== "string") {
      throw new JWTError(JWT_ERROR_TYPES.MISSING_TOKEN, "Refresh token is missing or invalid");
    }
    const decoded: any = await jwtVerifyAsync(token, CONFIG.REFRESH_SECRET, {
      issuer: CONFIG.ISSUER,
      audience: CONFIG.AUDIENCE,
      algorithms: ["HS256"],
    });
    if (decoded.type !== "refresh" || !decoded.userId) {
      throw new JWTError(JWT_ERROR_TYPES.INVALID, "Token is not a valid refresh token");
    }
    return { valid: true as const, payload: decoded, userId: decoded.userId };
  } catch (error: any) {
    if (error instanceof JWTError) throw error;
    let type = JWT_ERROR_TYPES.INVALID as string;
    if (error?.name === "TokenExpiredError") type = JWT_ERROR_TYPES.EXPIRED;
    if (error?.name === "JsonWebTokenError") type = JWT_ERROR_TYPES.MALFORMED;
    throw new JWTError(type, error?.message, { originalError: error?.message });
  }
}

export default {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  JWT_ERROR_TYPES,
  JWTError,
};

