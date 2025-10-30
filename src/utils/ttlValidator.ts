/**
 * SID TTL Validator
 * Ensures session/cookie/cache TTLs are aligned for sid-based auth
 */

import logger from "../config/logger.js";

interface SidTTLConfig {
  sessionVerificationTTLSeconds: number; // cache window for verification
  inactivityTimeoutSeconds: number;      // sliding inactivity timeout
  absoluteTimeoutSeconds: number;        // absolute cap
  cookieMaxAgeMs: number;                // cookie Max-Age in ms
  cacheAuthVerificationSeconds?: number; // optional: CACHE_TTL_CONFIG.authVerification
}

interface TTLValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  configs: Record<string, number>;
}

export function validateSidTTLConsistency(configs: SidTTLConfig): TTLValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const cookieTTLSeconds = Math.floor(configs.cookieMaxAgeMs / 1000);
  const v = configs.sessionVerificationTTLSeconds;
  const inact = configs.inactivityTimeoutSeconds;
  const abs = configs.absoluteTimeoutSeconds;
  const cacheAuth = configs.cacheAuthVerificationSeconds;

  logger.info("[SID TTL] Validating TTLs", {
    sessionVerificationTTLSeconds: v,
    inactivityTimeoutSeconds: inact,
    absoluteTimeoutSeconds: abs,
    cookieTTLSeconds,
    cacheAuthVerificationSeconds: cacheAuth,
  });

  // Inactivity should exceed verification TTL to allow sliding window before expiry
  if (!(inact > v)) {
    errors.push(`inactivityTimeoutSeconds (${inact}) must be > sessionVerificationTTLSeconds (${v})`);
  }

  // Absolute must be >= inactivity and typically much larger
  if (abs < inact) {
    errors.push(`absoluteTimeoutSeconds (${abs}) must be >= inactivityTimeoutSeconds (${inact})`);
  } else if (abs < inact * 2) {
    warnings.push("absoluteTimeoutSeconds is close to inactivity; consider a larger gap");
  }

  // Cookie Max-Age should match inactivity for sliding cookie update
  if (cookieTTLSeconds !== inact) {
    warnings.push(`Cookie Max-Age (${cookieTTLSeconds}) should equal inactivityTimeoutSeconds (${inact}) for sliding expiry`);
  }

  // If cache TTL provided, ensure it doesn't exceed verification window
  if (typeof cacheAuth === 'number' && cacheAuth > v) {
    warnings.push(`cacheAuthVerificationSeconds (${cacheAuth}) should be <= sessionVerificationTTLSeconds (${v})`);
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    configs: {
      sessionVerificationTTLSeconds: v,
      inactivityTimeoutSeconds: inact,
      absoluteTimeoutSeconds: abs,
      cookieTTLSeconds,
      cacheAuthVerificationSeconds: cacheAuth ?? -1,
    },
  };
}

export function validateSidConfigSynchronization(sessionConfig: any, cookieMaxAgeMs: number, cacheAuthVerificationSeconds?: number): TTLValidationResult {
  return validateSidTTLConsistency({
    sessionVerificationTTLSeconds: Number(sessionConfig.sessionVerificationTTL),
    inactivityTimeoutSeconds: Number(sessionConfig.inactivityTimeout),
    absoluteTimeoutSeconds: Number(sessionConfig.absoluteSessionTimeout),
    cookieMaxAgeMs: Number(cookieMaxAgeMs),
    cacheAuthVerificationSeconds,
  });
}

export function validateSidTTLAtStartup(configs: SidTTLConfig): boolean {
  const result = validateSidTTLConsistency(configs);

  if (result.errors.length > 0) {
    logger.error("[SID TTL] ❌ TTL validation failed");
    result.errors.forEach(e => logger.error(`  - ${e}`));
  }
  if (result.warnings.length > 0) {
    logger.warn("[SID TTL] ⚠️ TTL warnings");
    result.warnings.forEach(w => logger.warn(`  - ${w}`));
  }

  if (!result.isValid && process.env.NODE_ENV === 'production') {
    throw new Error("SID TTL validation failed in production");
  }
  return result.isValid;
}

