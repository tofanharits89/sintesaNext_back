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

  // Check for common patterns
  const commonPatterns = [
    /(.)\1{2,}/, // Repeated characters (aaa, 111)
    /^[a-z]+$/i, // Only letters
    /^[0-9]+$/, // Only numbers
    /123|234|345|456|567|678|789|890/, // Sequential numbers
    /abc|bcd|cde|def|efg|fgh|ghi|hij|ijk|jkl|klm|lmn|mno|nop|opq|pqr|qrs|rst|stu|tuv|uvw|vwx|wxy|xyz/i, // Sequential letters
    /password|admin|user|login|welcome|qwerty|letmein/i, // Common words
  ];

  for (const pattern of commonPatterns) {
    if (pattern.test(password)) {
      errors.push("Password contains common patterns or words");
      strength = Math.max(0, strength - 20);
      break;
    }
  }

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

/**
 * Check if password was used recently by the user
 */
export const checkPasswordHistory = async (
  userId: string | number, // Accept both UUID string and number for compatibility
  newPassword: string,
  historyLimit: number = 5
): Promise<{ isReused: boolean; message?: string }> => {
  try {
    // Dynamically import to avoid circular dependencies
    const { default: PasswordHistory } = await import("../models/PasswordHistory.js");

    // Get last N password hashes for this user
    const passwordHistory = await PasswordHistory.findAll({
      where: { user_id: userId },
      order: [["created_at", "DESC"]],
      limit: historyLimit,
      attributes: ["password_hash"],
    });

    // Check if new password matches any previous passwords
    for (const record of passwordHistory) {
      const isMatch = await comparePassword(newPassword, record.password_hash);
      if (isMatch) {
        return {
          isReused: true,
          message: `Password was used recently. Please choose a different password (last ${historyLimit} passwords cannot be reused)`,
        };
      }
    }

    return { isReused: false };
  } catch (error: any) {
    logger.error(`Password history check failed: ${error.message}`);
    return { isReused: false }; // Fail open - don't block user
  }
};

/**
 * Save password to history
 */
export const savePasswordHistory = async (
  userId: string | number, // Accept both UUID string and number for compatibility
  passwordHash: string,
  historyLimit: number = 5
): Promise<void> => {
  try {
    // Dynamically import to avoid circular dependencies
    const { default: PasswordHistory } = await import("../models/PasswordHistory.js");

    // Add new password to history
    await PasswordHistory.create({
      user_id: userId,
      password_hash: passwordHash,
      created_at: new Date(),
    });

    // Clean up old history entries (keep only last N)
    const allHistory = await PasswordHistory.findAll({
      where: { user_id: userId },
      order: [["created_at", "DESC"]],
      attributes: ["id"],
    });

    if (allHistory.length > historyLimit) {
      const idsToDelete = allHistory.slice(historyLimit).map((record: any) => record.id);
      await PasswordHistory.destroy({
        where: { id: idsToDelete },
      });
      logger.debug(`Cleaned up ${idsToDelete.length} old password history entries for user ${userId}`);
    }
  } catch (error: any) {
    logger.error(`Failed to save password history: ${error.message}`);
    // Don't throw - this is non-critical
  }
};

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

  // 3. Check password history (if userId provided)
  if (userId) {
    const historyCheck = await checkPasswordHistory(userId, password);
    if (historyCheck.isReused) {
      errors.push(historyCheck.message || "Password was used recently");
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    strength: strengthCheck.strength,
  };
};

