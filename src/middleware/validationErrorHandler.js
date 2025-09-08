import { validationResult } from 'express-validator';
import { ValidationError } from '../utils/standardErrors.js';
import { createErrorResponse } from '../utils/responseUtils.js';
import { createUserFriendlyError } from '../utils/errorHandling.js';
import logger from '../config/logger.js';

/**
 * Validation error handler middleware for express-validator
 * Converts validation errors to standardized format
 */
export function handleValidationErrors(req, res, next) {
  const errors = validationResult(req);
  
  if (!errors.isEmpty()) {
    const validationErrors = errors.array();
    
    // Create ValidationError using the first error as primary
    const primaryError = validationErrors[0];
    const validationError = new ValidationError(
      primaryError.msg,
      primaryError.path || primaryError.param,
      {
        validationErrors: validationErrors,
        errorCount: validationErrors.length
      }
    );
    
    // Log validation error
    logger.warn('Validation Error:', {
      path: req.path,
      method: req.method,
      errors: validationErrors,
      userAgent: req.headers['user-agent'],
      ip: req.ip
    });
    
    // Pass to error handler
    return next(validationError);
  }
  
  next();
}

/**
 * Enhanced validation error handler with detailed field mapping
 * Provides more detailed validation error responses
 */
export function handleDetailedValidationErrors(req, res, next) {
  const errors = validationResult(req);
  
  if (!errors.isEmpty()) {
    const validationErrors = errors.array();
    
    // Group errors by field
    const errorsByField = validationErrors.reduce((acc, error) => {
      const field = error.path || error.param || 'unknown';
      if (!acc[field]) {
        acc[field] = [];
      }
      acc[field].push({
        message: error.msg,
        value: error.value,
        location: error.location
      });
      return acc;
    }, {});
    
    // Create primary error message
    const fieldCount = Object.keys(errorsByField).length;
    const totalErrors = validationErrors.length;
    
    let primaryMessage;
    if (fieldCount === 1) {
      const fieldName = Object.keys(errorsByField)[0];
      primaryMessage = `Validation failed for field '${fieldName}': ${validationErrors[0].msg}`;
    } else {
      primaryMessage = `Validation failed for ${fieldCount} field(s) with ${totalErrors} error(s)`;
    }
    
    const validationError = new ValidationError(
      primaryMessage,
      fieldCount === 1 ? Object.keys(errorsByField)[0] : null,
      {
        validationErrors: validationErrors,
        errorsByField: errorsByField,
        fieldCount: fieldCount,
        totalErrors: totalErrors
      }
    );
    
    // Log detailed validation error
    logger.warn('Detailed Validation Error:', {
      path: req.path,
      method: req.method,
      errorsByField: errorsByField,
      fieldCount: fieldCount,
      totalErrors: totalErrors,
      userAgent: req.headers['user-agent'],
      ip: req.ip
    });
    
    return next(validationError);
  }
  
  next();
}

/**
 * Quick validation check middleware
 * Immediately returns validation errors without passing to global handler
 */
export function quickValidationCheck(req, res, next) {
  const errors = validationResult(req);
  
  if (!errors.isEmpty()) {
    const validationErrors = errors.array();
    const primaryError = validationErrors[0];
    
    // Create user-friendly error message
    const userFriendlyError = createUserFriendlyError('validation', primaryError.msg, {
      field: primaryError.path || primaryError.param,
      validationErrors: validationErrors
    });
    
    // Create error response
    const errorResponse = createErrorResponse(
      userFriendlyError.message,
      'VALIDATION_ERROR',
      {
        type: 'validation',
        field: primaryError.path || primaryError.param,
        validationErrors: validationErrors,
        errorCount: validationErrors.length
      },
      req.id
    );
    
    // Add additional fields
    errorResponse.path = req.originalUrl || req.path;
    errorResponse.timestamp = new Date().toISOString();
    
    // Log and respond
    logger.warn('Quick Validation Check Failed:', {
      path: req.path,
      method: req.method,
      errors: validationErrors
    });
    
    return res.status(400).json(errorResponse);
  }
  
  next();
}

/**
 * Validation error formatter
 * Formats validation errors for consistent display
 */
export function formatValidationErrors(errors) {
  return errors.map(error => ({
    field: error.path || error.param,
    message: error.msg,
    value: error.value,
    location: error.location
  }));
}

/**
 * Custom validation error creator
 * Creates validation errors programmatically
 */
export function createValidationError(field, message, value = null) {
  return new ValidationError(
    message,
    field,
    {
      validationErrors: [{
        msg: message,
        param: field,
        path: field,
        value: value,
        location: 'body'
      }]
    }
  );
}

/**
 * Middleware factory for field-specific validation
 * Creates middleware that validates specific fields
 */
export function createFieldValidator(fieldName, validator, errorMessage) {
  return (req, res, next) => {
    const value = req.body[fieldName];
    
    if (!validator(value)) {
      const validationError = createValidationError(fieldName, errorMessage, value);
      return next(validationError);
    }
    
    next();
  };
}

/**
 * Sanitization helper
 * Sanitizes request data and handles validation
 */
export function sanitizeAndValidate(sanitizers = []) {
  return async (req, res, next) => {
    try {
      // Apply sanitizers
      for (const sanitizer of sanitizers) {
        await sanitizer.run(req);
      }
      
      // Check for validation errors after sanitization
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return handleValidationErrors(req, res, next);
      }
      
      next();
    } catch (error) {
      next(error);
    }
  };
}

export default handleValidationErrors;