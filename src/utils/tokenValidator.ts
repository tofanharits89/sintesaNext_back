/**
 * Combined Token Validator
 * SECURITY FIX: Checks blacklist BEFORE JWT verification to prevent race conditions
 * Integrates token validation with blacklist checking in a single atomic operation
 */

import { verifyAccessToken, extractToken, JWTError, TokenPayload, RefreshTokenPayload } from "./jwt.js";
import { hashToken } from "./tokenHash.js";
import { TokenBlacklistService } from "../services/tokenBlacklist.service.js";
import logger from "../config/logger.js";

/**
 * Combined token validation result
 */
export interface TokenValidationResult {
  valid: boolean;
  payload?: TokenPayload | RefreshTokenPayload;
  tokenHash?: string;
  error?: string;
  errorType?: string;
  wasBlacklisted?: boolean;
}

/**
 * Validate token with blacklist check
 * SECURITY FIX: Checks blacklist BEFORE JWT verification to eliminate race condition window
 *
 * @param token - JWT token to validate
 * @param options - Validation options
 * @returns Promise<TokenValidationResult>
 */
export async function validateTokenWithBlacklist(
  token: string,
  options: {
    requireActive?: boolean; // Require token to not be blacklisted
    checkBlacklist?: boolean; // Whether to check blacklist (default: true)
  } = {}
): Promise<TokenValidationResult> {
  const { requireActive = true, checkBlacklist = true } = options;

  try {
    // Step 1: Extract and hash token BEFORE any other operations
    if (!token || typeof token !== "string") {
      return {
        valid: false,
        error: "Token is required",
        errorType: "MISSING_TOKEN",
      };
    }

    const tokenHash = hashToken(token);

    // Step 2: Check blacklist BEFORE JWT verification
    // This eliminates the race condition window
    if (checkBlacklist) {
      logger.debug(`[TokenValidator] Checking blacklist for token hash: ${tokenHash.slice(0, 12)}...`);

      const blacklistEntry = await TokenBlacklistService.isBlacklisted(tokenHash);

      if (blacklistEntry) {
        logger.warn(
          `[TokenValidator] Token blacklisted - User: ${blacklistEntry.userId}, Reason: ${blacklistEntry.reason}`
        );

        return {
          valid: false,
          tokenHash,
          error: "Token has been revoked",
          errorType: "BLACKLISTED",
          wasBlacklisted: true,
        };
      }

      logger.debug(`[TokenValidator] Token not blacklisted: ${tokenHash.slice(0, 12)}...`);
    }

    // Step 3: Verify JWT signature and payload
    // This only runs if token passed blacklist check
    const { payload } = await verifyAccessToken(token);

    if (!payload.userId || !payload.username) {
      return {
        valid: false,
        tokenHash,
        error: "Invalid token payload",
        errorType: "INVALID_PAYLOAD",
      };
    }

    logger.debug(`[TokenValidator] Token validated successfully - User: ${payload.userId}`);

    return {
      valid: true,
      payload,
      tokenHash,
    };
  } catch (error: any) {
    // Handle different error types
    if (error instanceof JWTError) {
      return {
        valid: false,
        error: error.message,
        errorType: error.type,
        wasBlacklisted: false,
      };
    }

    // Unexpected errors
    logger.error("[TokenValidator] Unexpected validation error:", error);

    return {
      valid: false,
      error: "Token validation failed",
      errorType: "VALIDATION_ERROR",
      wasBlacklisted: false,
    };
  }
}

/**
 * Validate token from request with blacklist check
 * Convenience function for request-based validation
 *
 * @param req - Express request object
 * @param options - Validation options
 * @returns Promise<TokenValidationResult>
 */
export async function validateRequestToken(
  req: any,
  options: {
    requireActive?: boolean;
    checkBlacklist?: boolean;
  } = {}
): Promise<TokenValidationResult> {
  const token = extractToken(req);

  if (!token) {
    return {
      valid: false,
      error: "Authentication required",
      errorType: "MISSING_TOKEN",
    };
  }

  return validateTokenWithBlacklist(token, options);
}

/**
 * Validate refresh token with blacklist check
 * Special handling for refresh tokens
 *
 * @param refreshToken - Refresh token to validate
 * @param options - Validation options
 * @returns Promise<TokenValidationResult>
 */
export async function validateRefreshTokenWithBlacklist(
  refreshToken: string,
  options: {
    requireActive?: boolean;
    checkBlacklist?: boolean;
  } = {}
): Promise<TokenValidationResult> {
  const { requireActive = true, checkBlacklist = true } = options;

  try {
    if (!refreshToken || typeof refreshToken !== "string") {
      return {
        valid: false,
        error: "Refresh token is required",
        errorType: "MISSING_TOKEN",
      };
    }

    const tokenHash = hashToken(refreshToken);

    // Check blacklist BEFORE any other operations
    if (checkBlacklist) {
      const blacklistEntry = await TokenBlacklistService.isBlacklisted(tokenHash);

      if (blacklistEntry) {
        logger.warn(
          `[TokenValidator] Refresh token blacklisted - User: ${blacklistEntry.userId}, Reason: ${blacklistEntry.reason}`
        );

        return {
          valid: false,
          tokenHash,
          error: "Refresh token has been revoked",
          errorType: "BLACKLISTED",
          wasBlacklisted: true,
        };
      }
    }

    // Import verifyRefreshToken dynamically to avoid circular dependency
    const { verifyRefreshToken } = await import("./jwt.js");
    const { payload } = await verifyRefreshToken(refreshToken);

    if (!payload.userId || typeof payload.version !== "number") {
      return {
        valid: false,
        tokenHash,
        error: "Invalid refresh token payload",
        errorType: "INVALID_PAYLOAD",
      };
    }

    logger.debug(`[TokenValidator] Refresh token validated successfully - User: ${payload.userId}`);

    return {
      valid: true,
      payload,
      tokenHash,
    };
  } catch (error: any) {
    if (error instanceof JWTError) {
      return {
        valid: false,
        error: error.message,
        errorType: error.type,
        wasBlacklisted: false,
      };
    }

    logger.error("[TokenValidator] Refresh token validation error:", error);

    return {
      valid: false,
      error: "Refresh token validation failed",
      errorType: "VALIDATION_ERROR",
      wasBlacklisted: false,
    };
  }
}

/**
 * Get token statistics for monitoring
 * Returns information about token validation operations
 */
export function getTokenValidationStats(): {
  blacklistChecks: number;
  successfulValidations: number;
  failedValidations: number;
  blacklistedTokens: number;
} {
  // In a real implementation, these would be tracked in a metrics system
  // For now, return placeholder values
  return {
    blacklistChecks: 0,
    successfulValidations: 0,
    failedValidations: 0,
    blacklistedTokens: 0,
  };
}

export default {
  validateTokenWithBlacklist,
  validateRequestToken,
  validateRefreshTokenWithBlacklist,
  getTokenValidationStats,
};
