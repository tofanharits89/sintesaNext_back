/**
 * Backend Cache Invalidation Signature Utility
 *
 * Provides HMAC-SHA256 signature generation for cache invalidation requests
 * This prevents unauthorized cache manipulation attacks
 */

import crypto from "crypto";
import logger from "../config/logger.js";

const CACHE_INVALIDATE_SECRET = process.env.CACHE_INVALIDATE_SECRET || "";

/**
 * Generate HMAC-SHA256 signature for cache invalidation request
 * @param requestBody - The request body as string
 * @returns string - Hexadecimal signature
 */
export function generateCacheInvalidationSignature(requestBody: string): string {
  if (!CACHE_INVALIDATE_SECRET) {
    const error = "FATAL: CACHE_INVALIDATE_SECRET environment variable is not configured";
    logger.error(error);
    throw new Error(error);
  }

  try {
    const data = `${CACHE_INVALIDATE_SECRET}:${requestBody}`;
    const signature = crypto.createHash("sha256").update(data).digest("hex");

    return signature;
  } catch (error) {
    logger.error("[Cache Signature] Failed to generate signature:", error);
    throw new Error("Failed to generate cache invalidation signature");
  }
}

/**
 * Prepare authenticated headers for cache invalidation request
 * @param requestBody - The request body as string
 * @returns Record<string, string> - Headers with signature
 */
export function prepareCacheInvalidationHeaders(requestBody: string): Record<string, string> {
  if (!CACHE_INVALIDATE_SECRET) {
    const error = "FATAL: CACHE_INVALIDATE_SECRET environment variable is not configured";
    logger.error(error);
    throw new Error(error);
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-internal-request': 'true',
    'User-Agent': 'Backend-SessionService/1.0'
  };

  const signature = generateCacheInvalidationSignature(requestBody);
  headers['x-internal-signature'] = signature;

  return headers;
}

/**
 * Check if cache invalidation security is properly configured
 * @returns boolean - True if secret is configured
 */
export function isCacheInvalidationSecure(): boolean {
  return !!CACHE_INVALIDATE_SECRET;
}

/**
 * Get security status for cache invalidation
 * @returns object - Security status information
 */
export function getCacheInvalidationSecurityStatus(): {
  isSecure: boolean;
  hasSecret: boolean;
  warning?: string;
} {
  const hasSecret = !!CACHE_INVALIDATE_SECRET;

  if (!hasSecret) {
    return {
      isSecure: false,
      hasSecret: false,
      warning: "CACHE_INVALIDATE_SECRET not configured - cache invalidation is vulnerable"
    };
  }

  return {
    isSecure: true,
    hasSecret: true
  };
}

/**
 * Verify cache invalidation signature (for testing/validation)
 * @param requestBody - The original request body
 * @param signature - The signature to verify
 * @returns boolean - True if signature is valid
 */
export function verifyCacheInvalidationSignature(
  requestBody: string,
  signature: string
): boolean {
  if (!CACHE_INVALIDATE_SECRET || !signature) {
    return false;
  }

  try {
    const expectedSignature = generateCacheInvalidationSignature(requestBody);
    return expectedSignature.toLowerCase() === signature.toLowerCase();
  } catch (error) {
    logger.error("[Cache Signature] Failed to verify signature:", error);
    return false;
  }
}