/**
 * Token Validation Module
 * Handles JWT token extraction, verification, and validation
 */

import { Request, Response, NextFunction } from "express";
import {
  verifyAccessToken,
  extractToken,
  JWTError,
} from "../../utils/jwt.js";
import { hashToken } from "../../utils/tokenHash.js";
import { User } from "../../models/index.js";
import { AuthenticationError } from "../../utils/standardErrors.js";
import logger from "../../config/logger.js";
import { config } from "../../config/index.js";
import { TokenBlacklistService } from "../../services/tokenBlacklist.service.js";

export interface TokenValidationResult {
  token: string;
  tokenHash: string;
  payload: any;
  user: any;
}

/**
 * Extract and verify JWT token from request
 */
export async function validateAndExtractToken(
  req: Request
): Promise<TokenValidationResult> {
  const token = extractToken(req);

  if (!token) {
    throw new AuthenticationError("Authentication required");
  }

  // Generate token hash for session tracking
  const tokenHash = hashToken(token);

  // Verify JWT token using centralized config
  const { payload } = await verifyAccessToken(token);

  // Enforce blacklist before any DB work
  const blacklistEntry = await TokenBlacklistService.isBlacklisted(tokenHash);
  if (blacklistEntry) {
    throw new AuthenticationError("Token revoked");
  }

  // Get user from database
  const user = await User.findByPk(payload.userId);
  if (!user || user.status !== "active") {
    throw new AuthenticationError("User not found or inactive");
  }

  return {
    token,
    tokenHash,
    payload,
    user,
  };
}

/**
 * Optional token validation - doesn't throw if token is missing
 */
export async function optionalTokenValidation(
  req: Request
): Promise<TokenValidationResult | null> {
  try {
    return await validateAndExtractToken(req);
  } catch (error) {
    // Return null for optional validation
    return null;
  }
}

/**
 * Main token validation middleware
 */
export const TokenValidator = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await validateAndExtractToken(req);

    // Attach to request
    (req as any).tokenHash = result.tokenHash;

    // Debug logging with centralized config
    if (config.app.env === "development") {
      logger.debug("[TokenValidator] Token validated successfully", {
        userId: result.user.id,
        path: req.path,
        method: req.method,
      });
    }

    next();
  } catch (error: any) {
    if (error instanceof AuthenticationError || error instanceof JWTError) {
      throw error;
    }
    logger.error("Token validation error:", error);
    throw new AuthenticationError("Authentication failed");
  }
};

/**
 * Map user object for request
 */
export function mapUserForRequest(user: any) {
  const kdKanwil =
    user?.kd_kanwil ??
    user?.kdKanwil ??
    user?.kdkanwil ??
    null;

  const kdKppn =
    user?.kd_kppn ??
    user?.kdKppn ??
    user?.kdkppn ??
    null;

  return {
    id: user.id,
    username: user.username,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    kd_kanwil: kdKanwil,
    kdKanwil: kdKanwil,
    kdkanwil: kdKanwil,
    kd_kppn: kdKppn,
    kdKppn: kdKppn,
    kdkppn: kdKppn,
  };
}

/**
 * Token refresh threshold configuration
 */
export const DEFAULT_AUTO_REFRESH_THRESHOLD_SECONDS = 5 * 60; // 5 minutes
export const AUTO_REFRESH_THRESHOLD_SECONDS = Number.parseInt(
  process.env.AUTH_ACCESS_AUTO_REFRESH_THRESHOLD_SECONDS || "",
  10,
) || DEFAULT_AUTO_REFRESH_THRESHOLD_SECONDS;
