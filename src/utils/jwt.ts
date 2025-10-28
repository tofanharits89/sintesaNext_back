/**
 * Simplified JWT Token Management
 * Clean, secure JWT implementation with essential functionality only
 * No complex features like versioning, role-based TTLs, or background refresh
 */

import jwt from "jsonwebtoken";
import { promisify } from "util";
import logger from "../config/logger.js";

const jwtSignAsync = promisify(jwt.sign as any);
const jwtVerifyAsync = promisify(jwt.verify as any);

// JWT Configuration
const JWT_CONFIG = {
  ACCESS_SECRET: process.env.JWT_SECRET || "fallback-access-secret-change-in-production",
  REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || "fallback-refresh-secret-change-in-production",
  ISSUER: process.env.JWT_ISSUER || "sintesa-backend",
  AUDIENCE: process.env.JWT_AUDIENCE || "sintesa-frontend",
  // SECURITY FIX: Changed from 30m to 31m to align with session cache TTL
  // This prevents authentication failures at the TTL boundary
  ACCESS_EXPIRY: process.env.JWT_ACCESS_TTL || "31m",  // 31 minutes (aligned with cache TTL)
  REFRESH_EXPIRY: process.env.JWT_REFRESH_TTL || "7d",   // 7 days
} as const;

// JWT Error Types
export class JWTError extends Error {
  type: string;
  constructor(type: string, message: string) {
    super(message);
    this.name = "JWTError";
    this.type = type;
  }
}

export const JWT_ERRORS = {
  MISSING_TOKEN: "MISSING_TOKEN",
  EXPIRED: "EXPIRED", 
  INVALID: "INVALID",
  MALFORMED: "MALFORMED",
} as const;

/**
 * Token payload interface for access tokens
 */
export interface TokenPayload {
  userId: string;
  username: string;
  role: string;
  iat?: number;
  exp?: number;
}

/**
 * Token payload interface for refresh tokens
 */
export interface RefreshTokenPayload {
  userId: string;
  role: string;
  version: number;
  type: 'refresh';
  iat?: number;
  exp?: number;
}

/**
 * Extract token from request
 * Priority: Authorization header > Cookie
 */
export function extractToken(req: any): string | null {
  // Try Authorization header first
  const authHeader = req.headers?.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    return authHeader.substring(7);
  }
  
  // Try cookie (for HTTP-only access token)
  return req.cookies?.access_token || null;
}

/**
 * Generate access token
 */
export async function generateAccessToken(user: {
  id: string;
  username: string;
  role: string;
}): Promise<{ token: string; expiresIn: string }> {
  try {
    const payload: TokenPayload = {
      userId: user.id,
      username: user.username,
      role: user.role,
    };

    const token = await jwtSignAsync(payload, JWT_CONFIG.ACCESS_SECRET, {
      issuer: JWT_CONFIG.ISSUER,
      audience: JWT_CONFIG.AUDIENCE,
      expiresIn: JWT_CONFIG.ACCESS_EXPIRY,
      algorithm: "HS256",
    });

    return { token, expiresIn: JWT_CONFIG.ACCESS_EXPIRY };
  } catch (error: any) {
    logger.error("Failed to generate access token:", error);
    throw new JWTError(JWT_ERRORS.INVALID, "Failed to generate access token");
  }
}

/**
 * Generate refresh token
 */
export async function generateRefreshToken(user: {
  id: string;
  role: string;
  refreshTokenVersion?: number;
}): Promise<{ token: string; expiresIn: string }> {
  try {
    const payload = {
      userId: user.id,
      type: "refresh",
      role: user.role,
      version: user.refreshTokenVersion || 1,
    };

    const token = await jwtSignAsync(payload, JWT_CONFIG.REFRESH_SECRET, {
      issuer: JWT_CONFIG.ISSUER,
      audience: JWT_CONFIG.AUDIENCE,
      expiresIn: JWT_CONFIG.REFRESH_EXPIRY,
      algorithm: "HS256",
    });

    return { token, expiresIn: JWT_CONFIG.REFRESH_EXPIRY };
  } catch (error: any) {
    logger.error("Failed to generate refresh token:", error);
    throw new JWTError(JWT_ERRORS.INVALID, "Failed to generate refresh token");
  }
}

/**
 * Verify access token
 */
export async function verifyAccessToken(token: string): Promise<{
  valid: true;
  payload: TokenPayload;
}> {
  try {
    if (!token || typeof token !== "string") {
      throw new JWTError(JWT_ERRORS.MISSING_TOKEN, "Access token is required");
    }

    const payload = await jwtVerifyAsync(token, JWT_CONFIG.ACCESS_SECRET, {
      issuer: JWT_CONFIG.ISSUER,
      audience: JWT_CONFIG.AUDIENCE,
      algorithms: ["HS256"],
    }) as TokenPayload;

    if (!payload.userId || !payload.username) {
      throw new JWTError(JWT_ERRORS.INVALID, "Invalid token payload");
    }

    return { valid: true, payload };
  } catch (error: any) {
    if (error instanceof JWTError) throw error;

    let code = 'INVALID';
    if (error.name === "TokenExpiredError") code = 'EXPIRED';
    if (error.name === "JsonWebTokenError") code = 'MALFORMED';

    throw new JWTError(code, error.message);
  }
}

/**
 * Safe access token validation - never throws
 * Returns {valid: boolean, payload?, error?, errorType?}
 */
export async function validateAccessToken(token: string): Promise<{
  valid: boolean;
  payload?: TokenPayload;
  error?: string;
  errorType?: string;
}> {
  try {
    const result = await verifyAccessToken(token);
    return { valid: true, payload: result.payload };
  } catch (error: any) {
    return {
      valid: false,
      error: error.message,
      errorType: error.type || error.name || 'UNKNOWN'
    };
  }
}

/**
 * Verify refresh token
 */
export async function verifyRefreshToken(token: string): Promise<{
  valid: true;
  payload: RefreshTokenPayload;
}> {
  try {
    if (!token || typeof token !== "string") {
      throw new JWTError(JWT_ERRORS.MISSING_TOKEN, "Refresh token is required");
    }

    const payload = await jwtVerifyAsync(token, JWT_CONFIG.REFRESH_SECRET, {
      issuer: JWT_CONFIG.ISSUER,
      audience: JWT_CONFIG.AUDIENCE,
      algorithms: ["HS256"],
    }) as any;

    if (payload.type !== "refresh" || !payload.userId) {
      throw new JWTError(JWT_ERRORS.INVALID, "Invalid refresh token");
    }

    if (typeof payload.version !== "number") {
      throw new JWTError(JWT_ERRORS.INVALID, "Refresh token version missing");
    }

    return {
      valid: true,
      payload: {
        userId: payload.userId,
        role: payload.role,
        version: payload.version,
        type: 'refresh',
      } as RefreshTokenPayload,
    };
  } catch (error: any) {
    if (error instanceof JWTError) throw error;

    let code = 'INVALID';
    if (error.name === "TokenExpiredError") code = 'EXPIRED';
    if (error.name === "JsonWebTokenError") code = 'MALFORMED';

    throw new JWTError(code, error.message);
  }
}

/**
 * Generate both access and refresh tokens
 */
export async function generateTokens(user: {
  id: string;
  username: string;
  role: string;
}): Promise<{
  accessToken: { token: string; expiresIn: string };
  refreshToken: { token: string; expiresIn: string };
}> {
  const [accessToken, refreshToken] = await Promise.all([
    generateAccessToken(user),
    generateRefreshToken(user),
  ]);

  return { accessToken, refreshToken };
}

/**
 * Validate JWT secrets on startup
 */
export function validateJWTSecrets(): void {
  const errors: string[] = [];
  
  if (!JWT_CONFIG.ACCESS_SECRET || JWT_CONFIG.ACCESS_SECRET.length < 32) {
    errors.push("JWT_SECRET must be at least 32 characters");
  }
  
  if (!JWT_CONFIG.REFRESH_SECRET || JWT_CONFIG.REFRESH_SECRET.length < 32) {
    errors.push("JWT_REFRESH_SECRET must be at least 32 characters");
  }
  
  if (JWT_CONFIG.ACCESS_SECRET === JWT_CONFIG.REFRESH_SECRET) {
    errors.push("JWT_SECRET and JWT_REFRESH_SECRET must be different");
  }
  
  // Visibility on effective TTLs to help catch configuration drift early
  try {
    const access = JWT_CONFIG.ACCESS_EXPIRY;
    const refresh = JWT_CONFIG.REFRESH_EXPIRY;
    logger.info("JWT TTL configuration", { access, refresh });
  } catch {}
  
  if (errors.length > 0) {
    const message = `JWT Configuration Errors:\n${errors.map(e => `  - ${e}`).join('\n')}`;
    
    if (process.env.NODE_ENV === "production") {
      throw new Error(message);
    } else {
      console.warn(`⚠️ WARNING: ${message}`);
    }
  }
  
  logger.info("JWT configuration validated successfully");
}

// Validate secrets on module load
validateJWTSecrets();

export default {
  generateAccessToken,
  generateRefreshToken,
  generateTokens,
  verifyAccessToken,
  verifyRefreshToken,
  validateAccessToken,
  extractToken,
  JWTError,
  JWT_ERRORS,
};
