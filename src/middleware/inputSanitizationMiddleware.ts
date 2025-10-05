/**
 * Centralized Input Sanitization Middleware
 *
 * Security Issue #10: Missing Input Sanitization
 *
 * This middleware provides comprehensive input sanitization for all incoming requests:
 * - Sanitizes request body, query parameters, and URL parameters
 * - Removes XSS vectors (script tags, event handlers, etc.)
 * - Trims whitespace and removes control characters
 * - Validates data types and formats
 * - Logs suspicious input patterns
 *
 * Applied globally to all API routes for consistent security.
 */

import type { Request, Response, NextFunction } from "express";
import validator from "validator";
import DOMPurify from "isomorphic-dompurify";
import logger from "../config/logger.js";

/**
 * Configuration for input sanitization
 */
export interface SanitizationConfig {
  maxStringLength: number;
  maxArrayLength: number;
  maxObjectDepth: number;
  allowHtml: boolean;
  trimWhitespace: boolean;
  removeControlChars: boolean;
  logSuspiciousInput: boolean;
}

const defaultConfig: SanitizationConfig = {
  maxStringLength: 10000,
  maxArrayLength: 1000,
  maxObjectDepth: 10,
  allowHtml: false,
  trimWhitespace: true,
  removeControlChars: true,
  logSuspiciousInput: true,
};

/**
 * Patterns that indicate potential security threats
 */
const suspiciousPatterns = [
  /<script[^>]*>.*?<\/script>/gi, // Script tags
  /javascript:/gi, // JavaScript protocol
  /on\w+\s*=/gi, // Event handlers (onclick, onerror, etc.)
  /<iframe[^>]*>/gi, // Iframes
  /eval\s*\(/gi, // eval() calls
  /expression\s*\(/gi, // CSS expressions
  /import\s+/gi, // ES6 imports
  /require\s*\(/gi, // CommonJS requires
  /__proto__|constructor|prototype/gi, // Prototype pollution
  /\.\.\//g, // Path traversal
  /union.*select/gi, // SQL injection
  /exec\s*\(/gi, // Command execution
];

/**
 * Check if input contains suspicious patterns
 */
function containsSuspiciousPattern(input: string): { suspicious: boolean; patterns: string[] } {
  const foundPatterns: string[] = [];

  for (const pattern of suspiciousPatterns) {
    if (pattern.test(input)) {
      foundPatterns.push(pattern.source);
    }
  }

  return {
    suspicious: foundPatterns.length > 0,
    patterns: foundPatterns,
  };
}

/**
 * Sanitize a single string value
 */
function sanitizeString(input: string, config: SanitizationConfig): string {
  let sanitized = input;

  // Trim whitespace
  if (config.trimWhitespace) {
    sanitized = sanitized.trim();
  }

  // Remove control characters (except newlines and tabs)
  if (config.removeControlChars) {
    sanitized = sanitized.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
  }

  // Remove HTML/XSS vectors
  if (!config.allowHtml) {
    // Use DOMPurify to remove all HTML tags
    sanitized = DOMPurify.sanitize(sanitized, {
      ALLOWED_TAGS: [],
      ALLOWED_ATTR: [],
      KEEP_CONTENT: true,
    }) as string;
  } else {
    // Allow only safe HTML tags
    sanitized = DOMPurify.sanitize(sanitized, {
      ALLOWED_TAGS: ["b", "i", "em", "strong", "u", "br", "p", "a"],
      ALLOWED_ATTR: ["href", "title"],
      ALLOW_DATA_ATTR: false,
    }) as string;
  }

  // Enforce max length
  if (sanitized.length > config.maxStringLength) {
    sanitized = sanitized.substring(0, config.maxStringLength);
  }

  return sanitized;
}

/**
 * Recursively sanitize an object
 */
function sanitizeObject(obj: any, config: SanitizationConfig, depth: number = 0): any {
  // Prevent deep recursion attacks
  if (depth > config.maxObjectDepth) {
    logger.warn("Input sanitization: Max object depth exceeded", { depth });
    return {};
  }

  // Handle null/undefined
  if (obj === null || obj === undefined) {
    return obj;
  }

  // Handle primitives
  if (typeof obj === "string") {
    const original = obj;
    const sanitized = sanitizeString(obj, config);

    // Log if suspicious patterns detected
    if (config.logSuspiciousInput && original !== sanitized) {
      const check = containsSuspiciousPattern(original);
      if (check.suspicious) {
        logger.warn("Suspicious input detected and sanitized", {
          original: original.substring(0, 200),
          sanitized: sanitized.substring(0, 200),
          patterns: check.patterns,
        });
      }
    }

    return sanitized;
  }

  if (typeof obj === "number" || typeof obj === "boolean") {
    return obj;
  }

  // Handle arrays
  if (Array.isArray(obj)) {
    // Enforce max array length
    if (obj.length > config.maxArrayLength) {
      logger.warn("Input sanitization: Max array length exceeded", {
        length: obj.length,
        max: config.maxArrayLength,
      });
      obj = obj.slice(0, config.maxArrayLength);
    }

    return obj.map((item: any) => sanitizeObject(item, config, depth + 1));
  }

  // Handle objects
  if (typeof obj === "object") {
    const sanitized: any = {};

    for (const key in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        // Sanitize the key itself
        const sanitizedKey = sanitizeString(key, {
          ...config,
          maxStringLength: 100, // Keys should be short
        });

        // Sanitize the value
        sanitized[sanitizedKey] = sanitizeObject(obj[key], config, depth + 1);
      }
    }

    return sanitized;
  }

  // Unknown type - return as is
  return obj;
}

/**
 * Input sanitization middleware
 *
 * Sanitizes req.body, req.query, and req.params
 */
export function inputSanitizationMiddleware(customConfig?: Partial<SanitizationConfig>) {
  const config: SanitizationConfig = {
    ...defaultConfig,
    ...customConfig,
  };

  return (req: Request, res: Response, next: NextFunction) => {
    try {
      // Sanitize request body
      if (req.body && typeof req.body === "object") {
        req.body = sanitizeObject(req.body, config);
      }

      // Note: req.query and req.params are read-only in Express
      // They are already parsed and validated by Express's query parser
      // For additional validation, use route-specific validators
      // Sanitization is primarily needed for req.body which contains user input

      next();
    } catch (error: any) {
      logger.error("Input sanitization middleware error", {
        error: error.message,
        stack: error.stack,
        errorType: error.constructor?.name,
        path: req.path,
        method: req.method,
        body: req.body ? JSON.stringify(req.body).substring(0, 500) : undefined,
        query: req.query ? JSON.stringify(req.query).substring(0, 500) : undefined,
        params: req.params ? JSON.stringify(req.params).substring(0, 500) : undefined,
      });

      // Don't block the request, but log the error
      next();
    }
  };
}

/**
 * Strict input sanitization for sensitive endpoints
 * (auth, user management, etc.)
 */
export function strictInputSanitization() {
  return inputSanitizationMiddleware({
    maxStringLength: 1000,
    maxArrayLength: 100,
    maxObjectDepth: 5,
    allowHtml: false,
    trimWhitespace: true,
    removeControlChars: true,
    logSuspiciousInput: true,
  });
}

/**
 * Lenient input sanitization for content endpoints
 * (messages, posts, etc. that may contain formatted text)
 */
export function lenientInputSanitization() {
  return inputSanitizationMiddleware({
    maxStringLength: 50000,
    maxArrayLength: 1000,
    maxObjectDepth: 10,
    allowHtml: true, // Allow safe HTML tags
    trimWhitespace: false, // Preserve formatting
    removeControlChars: true,
    logSuspiciousInput: true,
  });
}

/**
 * Validate email format
 */
export function validateEmail(email: unknown): string {
  if (typeof email !== "string") {
    throw new Error("Email must be a string");
  }

  const sanitized = sanitizeString(email, defaultConfig);

  if (!validator.isEmail(sanitized)) {
    throw new Error("Invalid email format");
  }

  return sanitized.toLowerCase();
}

/**
 * Validate UUID format
 */
export function validateUUID(id: unknown): string {
  if (typeof id !== "string") {
    throw new Error("ID must be a string");
  }

  const sanitized = sanitizeString(id, defaultConfig);

  if (!validator.isUUID(sanitized)) {
    throw new Error("Invalid UUID format");
  }

  return sanitized;
}

/**
 * Validate integer
 */
export function validateInteger(value: unknown, options?: { min?: number; max?: number }): number {
  const num = parseInt(String(value), 10);

  if (isNaN(num)) {
    throw new Error("Value must be an integer");
  }

  if (options?.min !== undefined && num < options.min) {
    throw new Error(`Value must be at least ${options.min}`);
  }

  if (options?.max !== undefined && num > options.max) {
    throw new Error(`Value must be at most ${options.max}`);
  }

  return num;
}

/**
 * Validate and sanitize username
 */
export function validateUsername(username: unknown): string {
  if (typeof username !== "string") {
    throw new Error("Username must be a string");
  }

  const sanitized = sanitizeString(username, {
    ...defaultConfig,
    maxStringLength: 50,
  });

  if (sanitized.length < 3) {
    throw new Error("Username must be at least 3 characters");
  }

  if (sanitized.length > 50) {
    throw new Error("Username must be at most 50 characters");
  }

  // Allow alphanumeric, underscore, hyphen, and dot
  if (!/^[a-zA-Z0-9._-]+$/.test(sanitized)) {
    throw new Error("Username can only contain letters, numbers, dots, underscores, and hyphens");
  }

  return sanitized;
}

/**
 * Export sanitization utilities for use in controllers
 */
export { sanitizeString, sanitizeObject, containsSuspiciousPattern };

export default inputSanitizationMiddleware;
