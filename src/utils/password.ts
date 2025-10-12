import bcrypt from "bcryptjs";
import crypto from "crypto";
import logger from "../config/logger.js";

/**
 * Hash a plain text password
 */
export const hashPassword = async (password: string): Promise<string> => {
  // Use lower cost in tests to speed up the suite; keep production strong
  const saltRounds = process.env.NODE_ENV === "test" ? 4 : 12;
  return await bcrypt.hash(password, saltRounds);
};

/**
 * Compare plain text password with hashed password
 */
export const comparePassword = async (
  plainPassword: string,
  hashedPassword: string
): Promise<boolean> => {
  return await bcrypt.compare(plainPassword, hashedPassword);
};

/**
 * Validate password strength with enhanced security checks
 */
export const validatePasswordStrength = (
  password: string
): { isValid: boolean; errors: string[]; strength: number } => {
  const minLength = 12;
  const errors: string[] = [];
  let strength = 0;

  // Basic validation
  if (typeof password !== "string" || password.length < minLength) {
    errors.push(`Password must be at least ${minLength} characters long`);
  } else {
    strength += 20;
  }

  if (!/[A-Z]/.test(password)) {
    errors.push("Password must contain at least one uppercase letter");
  } else {
    strength += 20;
  }

  if (!/[a-z]/.test(password)) {
    errors.push("Password must contain at least one lowercase letter");
  } else {
    strength += 20;
  }

  if (!/[0-9]/.test(password)) {
    errors.push("Password must contain at least one number");
  } else {
    strength += 20;
  }

  if (!/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(password)) {
    errors.push("Password must contain at least one special character");
  } else {
    strength += 20;
  }

  // Additional strength checks
  if (password.length >= 16) {
    strength += 10;
  }
  if (password.length >= 20) {
    strength += 10;
  }

  // Pattern rejection removed for easier password usage
  // Users can now use common patterns and repeated characters

  return {
    isValid: errors.length === 0,
    errors,
    strength: Math.min(100, strength),
  };
};

/**
 * Check if password has been compromised using Have I Been Pwned API
 * Uses k-anonymity model - only sends first 5 chars of SHA-1 hash
 */
export const checkPasswordBreach = async (
  password: string
): Promise<{ isBreached: boolean; breachCount: number }> => {
  try {
    // Generate SHA-1 hash of password
    const sha1Hash = crypto.createHash("sha1").update(password).digest("hex").toUpperCase();
    const prefix = sha1Hash.substring(0, 5);
    const suffix = sha1Hash.substring(5);

    // Query HIBP API with k-anonymity (only send first 5 chars)
    const response = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: {
        "User-Agent": "Sintesa-Security-Check",
      },
    });

    if (!response.ok) {
      logger.warn(`HIBP API request failed: ${response.status}`);
      return { isBreached: false, breachCount: 0 }; // Fail open - don't block user
    }

    const data = await response.text();
    const hashes = data.split("\n");

    // Check if our hash suffix appears in the results
    for (const line of hashes) {
      const [hashSuffix, count] = line.split(":");
      if (hashSuffix === suffix) {
        const breachCount = parseInt(count, 10);
        logger.warn(`Password found in ${breachCount} data breaches`);
        return { isBreached: true, breachCount };
      }
    }

    return { isBreached: false, breachCount: 0 };
  } catch (error: any) {
    logger.error(`Password breach check failed: ${error.message}`);
    return { isBreached: false, breachCount: 0 }; // Fail open - don't block user
  }
};

// Password history functions removed - users can now reuse passwords
// checkPasswordHistory and savePasswordHistory functions have been removed

/**
 * Comprehensive password validation with all security checks
 */
export const validatePasswordComprehensive = async (
  password: string,
  userId?: string | number // Accept both UUID string and number for compatibility
): Promise<{
  isValid: boolean;
  errors: string[];
  warnings: string[];
  strength: number;
}> => {
  const errors: string[] = [];
  const warnings: string[] = [];

  // 1. Basic strength validation
  const strengthCheck = validatePasswordStrength(password);
  errors.push(...strengthCheck.errors);

  // 2. Check for breached passwords
  const breachCheck = await checkPasswordBreach(password);
  if (breachCheck.isBreached) {
    if (breachCheck.breachCount > 100) {
      errors.push(
        `This password has been exposed in ${breachCheck.breachCount.toLocaleString()} data breaches and cannot be used`
      );
    } else {
      warnings.push(
        `This password has been found in ${breachCheck.breachCount} data breaches. Consider using a different password.`
      );
    }
  }

  // 3. Password history check removed - users can now reuse passwords

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    strength: strengthCheck.strength,
  };
};

