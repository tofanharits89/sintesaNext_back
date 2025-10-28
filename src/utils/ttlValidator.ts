/**
 * TTL Synchronization Validator
 * Ensures JWT, cache, and cookie TTLs are aligned to prevent authentication failures
 */

import logger from "../config/logger.js";

/**
 * TTL Configuration interfaces
 */
interface TTLConfig {
  jwtAccessTTL: number; // in seconds
  cacheTTL: number; // in seconds
  cookieTTL: number; // in milliseconds (will be converted to seconds for comparison)
}

/**
 * TTL Validation result
 */
interface TTLValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  configs: {
    jwt: number; // seconds
    cache: number; // seconds
    cookie: number; // seconds
  };
}

/**
 * Validate TTL synchronization across JWT, cache, and cookies
 * SECURITY FIX: Prevents authentication failures due to TTL mismatches
 *
 * @param configs - TTL configurations to validate
 * @returns TTLValidationResult with validation status and detailed information
 */
export function validateTTLSynchronization(configs: TTLConfig): TTLValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Convert cookie TTL from milliseconds to seconds for comparison
  const cookieTTLSeconds = configs.cookieTTL / 1000;

  // Log the TTL configurations
  logger.info("[TTL Validator] Validating TTL synchronization:", {
    jwtAccessTTL: `${configs.jwtAccessTTL}s (${configs.jwtAccessTTL / 60}m)`,
    cacheTTL: `${configs.cacheTTL}s (${configs.cacheTTL / 60}m)`,
    cookieTTL: `${configs.cookieTTL}ms (${cookieTTLSeconds}s / ${cookieTTLSeconds / 60}m)`,
  });

  // Check for exact alignment (JWT, cache, and cookie should all be 31 minutes = 1860 seconds)
  const expectedTTL = 31 * 60; // 31 minutes in seconds

  const jwtMatches = configs.jwtAccessTTL === expectedTTL;
  const cacheMatches = configs.cacheTTL === expectedTTL;
  const cookieMatches = cookieTTLSeconds === expectedTTL;

  // Critical errors if TTLs don't match
  if (!jwtMatches) {
    errors.push(
      `JWT access token TTL (${configs.jwtAccessTTL}s) does not match expected value (${expectedTTL}s)`
    );
  }

  if (!cacheMatches) {
    errors.push(
      `Session cache TTL (${configs.cacheTTL}s) does not match expected value (${expectedTTL}s)`
    );
  }

  if (!cookieMatches) {
    errors.push(
      `Cookie TTL (${cookieTTLSeconds}s) does not match expected value (${expectedTTL}s)`
    );
  }

  // Check for consistency between all three
  const allMatch = jwtMatches && cacheMatches && cookieMatches;

  if (!allMatch) {
    errors.push(
      `TTL MISMATCH: JWT (${configs.jwtAccessTTL}s), Cache (${configs.cacheTTL}s), Cookie (${cookieTTLSeconds}s)`
    );
  } else {
    logger.info("[TTL Validator] ✅ All TTLs are properly synchronized (31 minutes)");
  }

  // Warnings for near-matches (within 5 seconds - acceptable for clock skew)
  const tolerance = 5; // 5 seconds tolerance
  const jwtWithinTolerance = Math.abs(configs.jwtAccessTTL - expectedTTL) <= tolerance;
  const cacheWithinTolerance = Math.abs(configs.cacheTTL - expectedTTL) <= tolerance;
  const cookieWithinTolerance = Math.abs(cookieTTLSeconds - expectedTTL) <= tolerance;

  if (!jwtWithinTolerance && !jwtMatches) {
    warnings.push(
      `JWT TTL (${configs.jwtAccessTTL}s) is outside acceptable tolerance (${tolerance}s) of expected value`
    );
  }

  if (!cacheWithinTolerance && !cacheMatches) {
    warnings.push(
      `Cache TTL (${configs.cacheTTL}s) is outside acceptable tolerance (${tolerance}s) of expected value`
    );
  }

  if (!cookieWithinTolerance && !cookieMatches) {
    warnings.push(
      `Cookie TTL (${cookieTTLSeconds}s) is outside acceptable tolerance (${tolerance}s) of expected value`
    );
  }

  return {
    isValid: allMatch,
    errors,
    warnings,
    configs: {
      jwt: configs.jwtAccessTTL,
      cache: configs.cacheTTL,
      cookie: cookieTTLSeconds,
    },
  };
}

/**
 * Validate TTL synchronization from configuration objects
 * Extracts TTL values from config objects and validates them
 *
 * @param jwtConfig - JWT configuration (has ACCESS_EXPIRY)
 * @param sessionConfig - Session configuration (has accessTokenTTL)
 * @param cookieMaxAge - Cookie maxAge in milliseconds
 * @returns TTLValidationResult
 */
export function validateConfigTTLSynchronization(
  jwtConfig: any,
  sessionConfig: any,
  cookieMaxAge: number
): TTLValidationResult {
  // Parse JWT TTL from string format (e.g., "31m" -> 1860 seconds)
  const jwtTTLSeconds = parseJWTTLToSeconds(jwtConfig.ACCESS_EXPIRY);

  // Get cache TTL from session config (already in seconds)
  const cacheTTLSeconds = sessionConfig.accessTokenTTL;

  // Create validation request
  return validateTTLSynchronization({
    jwtAccessTTL: jwtTTLSeconds,
    cacheTTL: cacheTTLSeconds,
    cookieTTL: cookieMaxAge,
  });
}

/**
 * Parse JWT TTL string to seconds
 * Supports formats like "31m", "1800s", "0.5h"
 *
 * @param ttlString - TTL string (e.g., "31m", "1800s", "0.5h")
 * @returns TTL in seconds
 */
function parseJWTTLToSeconds(ttlString: string): number {
  if (!ttlString || typeof ttlString !== "string") {
    logger.warn("[TTL Validator] Invalid JWT TTL format, defaulting to 31 minutes");
    return 31 * 60;
  }

  const match = ttlString.match(/^(\d+(?:\.\d+)?)([smhd]?)$/);
  if (!match) {
    logger.warn(`[TTL Validator] Could not parse JWT TTL: ${ttlString}, defaulting to 31 minutes`);
    return 31 * 60;
  }

  const value = parseFloat(match[1]);
  const unit = match[2] || "s"; // Default to seconds

  switch (unit) {
    case "s":
      return value;
    case "m":
      return value * 60;
    case "h":
      return value * 3600;
    case "d":
      return value * 86400;
    default:
      logger.warn(`[TTL Validator] Unknown JWT TTL unit: ${unit}, defaulting to seconds`);
      return value;
  }
}

/**
 * Validate TTL synchronization at application startup
 * Logs results and handles errors appropriately
 *
 * @param configs - TTL configurations
 * @returns true if valid, false otherwise
 */
export function validateTTLSynchronizationAtStartup(configs: TTLConfig): boolean {
  const result = validateTTLSynchronization(configs);

  // Log all errors and warnings
  if (result.errors.length > 0) {
    logger.error("[TTL Validator] ❌ TTL Synchronization FAILED");
    result.errors.forEach((error) => {
      logger.error(`  - ${error}`);
    });
  }

  if (result.warnings.length > 0) {
    logger.warn("[TTL Validator] ⚠️ TTL Synchronization Warnings:");
    result.warnings.forEach((warning) => {
      logger.warn(`  - ${warning}`);
    });
  }

  // In production, fail on critical errors
  if (!result.isValid && process.env.NODE_ENV === "production") {
    logger.error("[TTL Validator] FATAL: TTL synchronization failed in production");
    logger.error("This will cause authentication failures. Please fix the TTL configuration.");
    throw new Error("TTL synchronization validation failed");
  }

  // In development, log but don't fail
  if (!result.isValid && process.env.NODE_ENV !== "production") {
    logger.warn("[TTL Validator] TTL synchronization issues detected in development");
    logger.warn("Authentication may fail at TTL boundary. Consider fixing the configuration.");
  }

  return result.isValid;
}

/**
 * Get expected TTL value
 * @returns Expected TTL in seconds (31 minutes)
 */
export function getExpectedTTL(): number {
  return 31 * 60; // 31 minutes
}

export default {
  validateTTLSynchronization,
  validateConfigTTLSynchronization,
  validateTTLSynchronizationAtStartup,
  getExpectedTTL,
};
