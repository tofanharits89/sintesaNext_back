/**
 * Canonical JWT utility: unified functions and error taxonomy.
 * Replaces jwt-optimized.js and token-validator.js
 */

import jwt from "jsonwebtoken";
import { promisify } from "util";

const jwtVerifyAsync = promisify(jwt.verify);
const jwtSignAsync = promisify(jwt.sign);

export const JWT_ERROR_TYPES = {
  MISSING_TOKEN: "MISSING_TOKEN",
  EXPIRED: "EXPIRED",
  INVALID: "INVALID",
  MALFORMED: "MALFORMED",
  INVALID_SIGNATURE: "INVALID_SIGNATURE",
  INVALID_ISSUER: "INVALID_ISSUER",
  INVALID_AUDIENCE: "INVALID_AUDIENCE",
};

// Token extraction helpers (header, cookies)
export function extractHttpToken(req) {
  const authHeader = req.headers?.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    return { token: authHeader.substring(7), source: "header" };
  }
  const cookieToken = req.cookies?.accessToken;
  if (cookieToken) {
    return { token: cookieToken, source: "cookie" };
  }
  // Query token disabled in production; use tokenExtractor for dev if needed
  if (
    process.env.NODE_ENV !== "production" &&
    typeof req.query?.token === "string" &&
    req.query.token.length > 0
  ) {
    return { token: req.query.token, source: "query" };
  }
  return { token: null, source: null };
}

// Utility: parse durations like '15m', '8h', '7d' to milliseconds
function durationToMs(str) {
  if (!str || typeof str !== "string") return 0;
  const m = str.match(/^\s*(\d+)\s*([smhd])\s*$/i);
  if (!m) return parseInt(str, 10) || 0;
  const n = parseInt(m[1], 10);
  const unit = m[2].toLowerCase();
  const map = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  return n * map[unit];
}

export class JWTError extends Error {
  constructor(type, message, details = {}) {
    super(message);
    this.name = "JWTError";
    this.type = type;
    this.details = details;
  }
}

const CONFIG = {
  ACCESS_SECRET: process.env.JWT_SECRET,
  REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
  ISSUER: process.env.JWT_ISSUER || "sintesa-backend",
  AUDIENCE: process.env.JWT_AUDIENCE || "sintesa-frontend",
  ACCESS_EXPIRY: process.env.JWT_EXPIRES_IN || "8h",
  REFRESH_EXPIRY: process.env.JWT_REFRESH_EXPIRES_IN || "7d",
};

if (process.env.NODE_ENV === "production") {
  if (!CONFIG.ACCESS_SECRET || !CONFIG.REFRESH_SECRET) {
    throw new Error("JWT secrets must be configured in production");
  }
}

export const ACCESS_EXPIRY_MS = durationToMs(CONFIG.ACCESS_EXPIRY);
export const REFRESH_EXPIRY_MS = durationToMs(CONFIG.REFRESH_EXPIRY);

export async function generateAccessToken(user) {
  try {
    const payload = {
      userId: user.id,
      username: user.username,
      role: user.role || "user",
      ...(user.fingerprint || user.fpr
        ? { fpr: user.fingerprint || user.fpr }
        : {}),
    };
    const token = await jwtSignAsync(payload, CONFIG.ACCESS_SECRET, {
      issuer: CONFIG.ISSUER,
      audience: CONFIG.AUDIENCE,
      expiresIn: CONFIG.ACCESS_EXPIRY,
      algorithm: "HS256",
    });
    return { token, expiresIn: CONFIG.ACCESS_EXPIRY };
  } catch (err) {
    throw new JWTError(
      JWT_ERROR_TYPES.INVALID,
      `Failed to generate access token: ${err.message}`
    );
  }
}

export async function generateRefreshToken(user) {
  try {
    const payload = {
      userId: user.id,
      type: "refresh",
      ...(user.fingerprint || user.fpr
        ? { fpr: user.fingerprint || user.fpr }
        : {}),
    };
    const token = await jwtSignAsync(payload, CONFIG.REFRESH_SECRET, {
      issuer: CONFIG.ISSUER,
      audience: CONFIG.AUDIENCE,
      expiresIn: CONFIG.REFRESH_EXPIRY,
      algorithm: "HS256",
    });
    return { token, expiresIn: CONFIG.REFRESH_EXPIRY };
  } catch (err) {
    throw new JWTError(
      JWT_ERROR_TYPES.INVALID,
      `Failed to generate refresh token: ${err.message}`
    );
  }
}

export async function verifyAccessToken(token) {
  try {
    if (!token || typeof token !== "string") {
      throw new JWTError(
        JWT_ERROR_TYPES.MISSING_TOKEN,
        "Token is missing or invalid"
      );
    }
    const decoded = await jwtVerifyAsync(token, CONFIG.ACCESS_SECRET, {
      issuer: CONFIG.ISSUER,
      audience: CONFIG.AUDIENCE,
      algorithms: ["HS256"],
    });
    if (!decoded.userId || !decoded.username) {
      throw new JWTError(
        JWT_ERROR_TYPES.INVALID,
        "Token missing required claims"
      );
    }
    return {
      valid: true,
      payload: decoded,
      user: {
        id: decoded.userId,
        username: decoded.username,
        role: decoded.role || "user",
      },
    };
  } catch (error) {
    if (error instanceof JWTError) throw error;
    let type = JWT_ERROR_TYPES.INVALID;
    if (error.name === "TokenExpiredError") type = JWT_ERROR_TYPES.EXPIRED;
    if (error.name === "JsonWebTokenError") type = JWT_ERROR_TYPES.MALFORMED;
    throw new JWTError(type, error.message, { originalError: error.message });
  }
}

export async function verifyRefreshToken(token) {
  try {
    if (!token || typeof token !== "string") {
      throw new JWTError(
        JWT_ERROR_TYPES.MISSING_TOKEN,
        "Refresh token is missing or invalid"
      );
    }
    const decoded = await jwtVerifyAsync(token, CONFIG.REFRESH_SECRET, {
      issuer: CONFIG.ISSUER,
      audience: CONFIG.AUDIENCE,
      algorithms: ["HS256"],
    });
    if (decoded.type !== "refresh" || !decoded.userId) {
      throw new JWTError(
        JWT_ERROR_TYPES.INVALID,
        "Token is not a valid refresh token"
      );
    }
    return { valid: true, payload: decoded, userId: decoded.userId };
  } catch (error) {
    if (error instanceof JWTError) throw error;
    let type = JWT_ERROR_TYPES.INVALID;
    if (error.name === "TokenExpiredError") type = JWT_ERROR_TYPES.EXPIRED;
    if (error.name === "JsonWebTokenError") type = JWT_ERROR_TYPES.MALFORMED;
    throw new JWTError(type, error.message, { originalError: error.message });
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
