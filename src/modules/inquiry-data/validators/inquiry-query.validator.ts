import { body, validationResult } from "express-validator";
import type { Request, Response, NextFunction } from "express";

/**
 * Validation rules for inquiry query execution
 */
export const validateInquiryQuery = [
  body("encryptedQuery")
    .notEmpty()
    .withMessage("Encrypted query is required")
    .isString()
    .withMessage("Encrypted query must be a string"),
  body("format")
    .optional()
    .isIn(["json", "csv", "excel"])
    .withMessage("Format must be one of: json, csv, excel"),
  body("page")
    .optional()
    .isInt({ min: 1 })
    .withMessage("Page must be a positive integer"),
  body("pageSize")
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage("Page size must be between 1 and 100"),
];

/**
 * Validation rules for query preview
 */
export const validatePreviewQuery = [
  body("encryptedQuery")
    .notEmpty()
    .withMessage("Encrypted query is required")
    .isString()
    .withMessage("Encrypted query must be a string"),
];

/**
 * Middleware to handle validation errors
 */
export const handleValidationErrors = (req: Request, res: Response, next: NextFunction) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: errors.array().map((error: any) => ({
        field: error.path || error.param,
        message: error.msg,
        value: error.value,
      })),
    });
  }
  next();
};
