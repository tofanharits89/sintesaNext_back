/**
 * Authentication configuration settings
 * Handles lockout policies and security parameters
 */

// Type definitions for authentication configuration
interface AuthConfig {
  LOCKOUT_START_ATTEMPTS: number;
  LOCKOUT_BASE_MINUTES: number;
  LOCKOUT_MULTIPLIER: number;
  LOCKOUT_MAX_MINUTES: number;
}

/**
 * Safely converts environment variable to integer with fallback
 * @param value - Environment variable value
 * @param defaultValue - Default value if conversion fails
 * @returns Parsed integer or default value
 */
const toInt = (value: string | undefined, defaultValue: number): number => {
  const parsed = parseInt(String(value), 10);
  return Number.isFinite(parsed) ? parsed : defaultValue;
};

// Authentication lockout configuration with environment overrides
export const LOCKOUT_START_ATTEMPTS: number = toInt(process.env.AUTH_LOCKOUT_START_ATTEMPTS, 5);
export const LOCKOUT_BASE_MINUTES: number = toInt(process.env.AUTH_LOCKOUT_BASE_MINUTES, 1);
export const LOCKOUT_MULTIPLIER: number = toInt(process.env.AUTH_LOCKOUT_MULTIPLIER, 2);
export const LOCKOUT_MAX_MINUTES: number = toInt(process.env.AUTH_LOCKOUT_MAX_MINUTES, 60);

// Default export for backward compatibility
const authConfig: AuthConfig = {
  LOCKOUT_START_ATTEMPTS,
  LOCKOUT_BASE_MINUTES,
  LOCKOUT_MULTIPLIER,
  LOCKOUT_MAX_MINUTES,
};

export default authConfig;