/**
 * Validation helpers for controllers
 * Maintains existing validation behavior while reducing duplication
 */

/**
 * Validate required parameters
 * Maintains existing parameter validation patterns
 */
export const validateRequired = (params, rules) => {
  const errors = [];
  const sanitized = {};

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
export const validateMonth = (month) => {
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
export const validateYear = (year, minYear = 2020, maxYear = 2030) => {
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
export const validateUUID = (value) => {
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
export const validateDate = (dateString) => {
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
  id: (required = true) => ({
    required,
    type: "string",
    validate: validateUUID,
  }),

  // Common name validation
  name: (required = true, maxLength = 255) => ({
    required,
    type: "string",
    minLength: 1,
    maxLength,
  }),

  // Common email validation
  email: (required = true) => ({
    required,
    type: "email",
  }),

  // Common year validation
  year: (required = false) => ({
    required,
    type: "number",
    validate: (value) => validateYear(value),
  }),

  // Common month validation
  month: (required = false) => ({
    required,
    type: "number",
    validate: validateMonth,
  }),

  // Common date validation
  date: (required = false) => ({
    required,
    type: "string",
    validate: validateDate,
  }),

  // Common pagination validation
  page: (required = false) => ({
    required,
    type: "number",
    min: 1,
    max: 10000,
  }),

  limit: (required = false) => ({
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
export const validateRequestBody = (body, schema) => {
  return validateRequired(body, schema);
};

/**
 * Validate query parameters against schema
 * Maintains existing query validation behavior
 */
export const validateQueryParams = (query, schema) => {
  return validateRequired(query, schema);
};

/**
 * Create middleware for request validation
 * Reduces boilerplate in route definitions
 */
export const validateRequest = (bodySchema = {}, querySchema = {}) => {
  return (req, res, next) => {
    const errors = [];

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
      return res.status(400).json({
        success: false,
        message: errors.join(", "),
        errors: errors.map((error) => ({ message: error })),
      });
    }

    next();
  };
};