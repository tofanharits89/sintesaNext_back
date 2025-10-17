/**
 * Token Hashing Utility
 * 
 * Shared utility for consistent token hashing across authentication flows
 * Eliminates code duplication between HTTP and Socket.IO authentication
 */

import { createHash } from "crypto";

/**
 * Generate SHA-256 hash of authentication token
 * Used for session tracking and validation
 * 
 * @param token - JWT access token or refresh token
 * @returns SHA-256 hash in hexadecimal format
 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Alias for hashToken for backward compatibility
 * @deprecated Use hashToken instead
 */
export function sha256Hex(token: string): string {
  return hashToken(token);
}
