/**
 * Validation helpers for controllers
 * Maintains existing validation behavior while reducing duplication
 */

import { Request, Response, NextFunction } from 'express';

// Type definitions
interface ValidationRule {
  required?: boolean;
  type?: 'string' | 'number' | 'email' | 'array';
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  pattern?: RegExp;
  validate?: (value: any) => string | null;
}

interface ValidationRules {
  [key: string]: ValidationRule;
}

interface ValidationResult {
  errors: string[];
  sanitized: Record<string, any>;
}

// Extend Express Request interface to include validated data
declare global {
  namespace Express {
    interface Request {
      validatedBody?: Record<string, any>;
      validatedQuery?: Record<string, any>;
    }
  }
}

/**
 * Validate required parameters
 * Maintains existing parameter validation patterns
 */
export const validateRequired = (params: Record<string, any>, rules: ValidationRules): ValidationResult => {
  const errors: string[] = [];
  const sanitized: Record<string, any> = {};

  Object.entries(rules).forEach(([key, rule]) => {
    const value = params[key];

    // Handle required validation
    if (rule.required) {
      if (value === undefined || value === null || String(value).trim() === "") {
        errors.push(`${key} is required`);
        return;
      }
    }

    // Skip further validation if not required and empty
    if (!rule.required && (value === undefined || value === null || String(value).trim() === "")) {
      return;
    }

    // Type validation
    if (rule.type === "number") {
      const numValue = Number(value);
      if (!Number.isFinite(numValue)) {
        errors.push(`${key} must be a number`);
        return;
      }
      
      // Range validation
      if (rule.min !== undefined && numValue < rule.min) {
        errors.push(`${key} must be at least ${rule.min}`);
        return;
      }
      if (rule.max !== undefined && numValue > rule.max) {
        errors.push(`${key} must be at most ${rule.max}`);
        return;
      }
      
      sanitized[key] = numValue;
    } else if (rule.type === "string") {
      const strValue = String(value).trim();
      
      // Length validation
      if (rule.minLength && strValue.length < rule.minLength) {
        errors.push(`${key} must be at least ${rule.minLength} characters`);
        return;
      }
      if (rule.maxLength && strValue.length > rule.maxLength) {
        errors.push(`${key} must be at most ${rule.maxLength} characters`);
        return;
      }
      
      // Pattern validation
      if (rule.pattern && !rule.pattern.test(strValue)) {
        errors.push(`${key} format is invalid`);
        return;
      }
      
      sanitized[key] = strValue;
    } else if (rule.type === "email") {
      const emailValue = String(value).trim().toLowerCase();
      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      
      if (!emailPattern.test(emailValue)) {
        errors.push(`${key} must be a valid email address`);
        return;
      }
      
      sanitized[key] = emailValue;
    } else if (rule.type === "array") {
      if (!Array.isArray(value)) {
        errors.push(`${key} must be an array`);
        return;
      }
      
      if (rule.minItems && value.length < rule.minItems) {
        errors.push(`${key} must have at least ${rule.minItems} items`);
        return;
      }
      if (rule.maxItems && value.length > rule.maxItems) {
        errors.push(`${key} must have at most ${rule.maxItems} items`);
        return;
      }
      
      sanitized[key] = value;
    } else {
      sanitized[key] = value;
    }

    // Custom validation function
    if (rule.validate && typeof rule.validate === "function") {
      const customError = rule.validate(sanitized[key]);
      if (customError) {
        errors.push(`${key}: ${customError}`);
      }
    }
  });

  return { errors, sanitized };
};

/**
 * Validate month parameter (1-12)
 * Maintains existing month validation behavior
 */
export const validateMonth = (month: any): string | null => {
  const monthNum = Number(month);
  if (!Number.isFinite(monthNum) || monthNum < 1 || monthNum > 12) {
    return "must be a number between 1 and 12";
  }
  return null;
};

/**
 * Validate year parameter
 * Maintains existing year validation behavior
 */
export const validateYear = (year: any, minYear: number = 2020, maxYear: number = 2030): string | null => {
  const yearNum = Number(year);
  if (!Number.isFinite(yearNum)) {
    return "must be a number";
  }
  if (yearNum < minYear || yearNum > maxYear) {
    return `must be between ${minYear} and ${maxYear}`;
  }
  return null;
};

/**
 * Validate UUID format
 * Maintains existing UUID validation behavior
 */
export const validateUUID = (value: any): string | null => {
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(value)) {
    return "must be a valid UUID";
  }
  return null;
};

/**
 * Validate date format (YYYY-MM-DD)
 * Maintains existing date validation behavior
 */
export const validateDate = (dateString: any): string | null => {
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  if (!datePattern.test(dateString)) {
    return "must be in YYYY-MM-DD format";
  }
  
  const date = new Date(dateString);
  if (isNaN(date.getTime())) {
    return "must be a valid date";
  }
  
  return null;
};

/**
 * Create validation rules for common patterns
 * Maintains existing validation patterns while improving reusability
 */
export const createValidationRules = {
  // Common ID validation
  id: (required: boolean = true): ValidationRule => ({
    required,
    type: "string",
    validate: validateUUID,
  }),

  // Common name validation
  name: (required: boolean = true, maxLength: number = 255): ValidationRule => ({
    required,
    type: "string",
    minLength: 1,
    maxLength,
  }),

  // Common email validation
  email: (required: boolean = true): ValidationRule => ({
    required,
    type: "email",
  }),

  // Common year validation
  year: (required: boolean = false): ValidationRule => ({
    required,
    type: "number",
    validate: (value: any) => validateYear(value),
  }),

  // Common month validation
  month: (required: boolean = false): ValidationRule => ({
    required,
    type: "number",
    validate: validateMonth,
  }),

  // Common date validation
  date: (required: boolean = false): ValidationRule => ({
    required,
    type: "string",
    validate: validateDate,
  }),

  // Common pagination validation
  page: (required: boolean = false): ValidationRule => ({
    required,
    type: "number",
    min: 1,
    max: 10000,
  }),

  limit: (required: boolean = false): ValidationRule => ({
    required,
    type: "number",
    min: 1,
    max: 100,
  }),
};

/**
 * Validate request body against schema
 * Maintains existing body validation behavior
 */
export const validateRequestBody = (body: Record<string, any>, schema: ValidationRules): ValidationResult => {
  return validateRequired(body, schema);
};

/**
 * Validate query parameters against schema
 * Maintains existing query validation behavior
 */
export const validateQueryParams = (query: Record<string, any>, schema: ValidationRules): ValidationResult => {
  return validateRequired(query, schema);
};

/**
 * Create middleware for request validation
 * Reduces boilerplate in route definitions
 */
export const validateRequest = (bodySchema: ValidationRules = {}, querySchema: ValidationRules = {}) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const errors: string[] = [];

    // Validate body
    if (Object.keys(bodySchema).length > 0) {
      const bodyValidation = validateRequestBody(req.body || {}, bodySchema);
      if (bodyValidation.errors.length > 0) {
        errors.push(...bodyValidation.errors);
      } else {
        req.validatedBody = bodyValidation.sanitized;
      }
    }

    // Validate query
    if (Object.keys(querySchema).length > 0) {
      const queryValidation = validateQueryParams(req.query || {}, querySchema);
      if (queryValidation.errors.length > 0) {
        errors.push(...queryValidation.errors);
      } else {
        req.validatedQuery = queryValidation.sanitized;
      }
    }

    // Return validation errors if any
    if (errors.length > 0) {
      res.status(400).json({
        success: false,
        message: errors.join(", "),
        errors: errors.map((error) => ({ message: error })),
      });
      return;
    }

    next();
  };
};