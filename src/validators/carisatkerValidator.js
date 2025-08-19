import { query, param, validationResult } from 'express-validator';

/**
 * Validation rules for getting all carisatker with search
 */
export const validateGetAllCarisatker = [
  query('search')
    .optional()
    .isString()
    .trim()
    .isLength({ min: 1, max: 100 })
    .withMessage('Search term must be between 1 and 100 characters'),
  
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Limit must be a number between 1 and 100'),
];

/**
 * Validation rules for getting carisatker by code
 */
export const validateGetCarisatkerByCode = [
  param('kdsatker')
    .notEmpty()
    .withMessage('Kdsatker is required')
    .isString()
    .trim()
    .isLength({ min: 1, max: 10 })
    .withMessage('Kdsatker must be between 1 and 10 characters')
    .matches(/^[A-Za-z0-9]+$/)
    .withMessage('Kdsatker must contain only alphanumeric characters'),
];

/**
 * Middleware to handle validation errors
 */
export const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array().map(error => ({
        field: error.path,
        message: error.msg,
        value: error.value,
      })),
    });
  }
  
  next();
};