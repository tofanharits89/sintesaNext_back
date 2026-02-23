import { query, param, validationResult } from "express-validator";

/** Validation rules for getting all carisatker with search */
export const validateGetAllCarisatker = [
  query("search").optional().isString().trim().isLength({ min: 1, max: 100 }).withMessage("Search term must be between 1 and 100 characters"),
  query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("Limit must be a number between 1 and 100"),
];

/** Validation rules for getting carisatker by code */
export const validateGetCarisatkerByCode = [
  param("kdsatker")
    .notEmpty()
    .withMessage("Kdsatker is required")
    .isString()
    .trim()
    .isLength({ min: 1, max: 10 })
    .withMessage("Kdsatker must be between 1 and 10 characters")
    .matches(/^[A-Za-z0-9]+$/)
    .withMessage("Kdsatker must contain only alphanumeric characters"),
];

/** Validation rules for listing satker ADK/DIPA documents */
export const validateGetSatkerDipaDocuments = [
  param("kdsatker")
    .notEmpty()
    .withMessage("Kdsatker is required")
    .isString()
    .trim()
    .isLength({ min: 1, max: 10 })
    .withMessage("Kdsatker must be between 1 and 10 characters")
    .matches(/^[A-Za-z0-9]+$/)
    .withMessage("Kdsatker must contain only alphanumeric characters"),
  query("year")
    .optional()
    .isInt({ min: 2013, max: 2100 })
    .withMessage("Year must be between 2013 and 2100"),
];

/** Validation rules for downloading satker ADK/DIPA files */
export const validateDownloadSatkerDipaDocument = [
  param("kdsatker")
    .notEmpty()
    .withMessage("Kdsatker is required")
    .isString()
    .trim()
    .isLength({ min: 1, max: 10 })
    .withMessage("Kdsatker must be between 1 and 10 characters")
    .matches(/^[A-Za-z0-9]+$/)
    .withMessage("Kdsatker must contain only alphanumeric characters"),
  query("year")
    .notEmpty()
    .withMessage("Year is required")
    .isInt({ min: 2013, max: 2100 })
    .withMessage("Year must be between 2013 and 2100"),
  query("nmfile")
    .notEmpty()
    .withMessage("nmfile is required")
    .isString()
    .trim()
    .isLength({ min: 1, max: 512 })
    .withMessage("nmfile must be between 1 and 512 characters"),
  query("folder")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 512 })
    .withMessage("folder must be 512 characters or less"),
  query("norev")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 64 })
    .withMessage("norev must be 64 characters or less"),
];

/** Middleware to handle validation errors */
export const handleValidationErrors = (req: any, res: any, next: any) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: errors.array().map((error: any) => ({ field: error.path, message: error.msg, value: error.value })),
    });
  }
  next();
};

