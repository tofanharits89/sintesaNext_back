import { body, param, query, validationResult } from "express-validator";

/**
 * Validation rules for creating a saved query
 */
export const validateCreateSavedQuery = [
  body("name")
    .notEmpty()
    .withMessage("Query name is required")
    .isString()
    .trim()
    .isLength({ min: 1, max: 255 })
    .withMessage("Query name must be between 1 and 255 characters"),

  body("description")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 1000 })
    .withMessage("Description must be less than 1000 characters"),

  body("reportParams")
    .notEmpty()
    .withMessage("Report parameters are required")
    .isObject()
    .withMessage("Report parameters must be an object")
    .custom((value) => {
      const requiredFields = ["tahun", "tipeLaporan", "pembulatan"];
      for (const field of requiredFields) {
        if (!value[field]) {
          throw new Error(`Report parameters must include ${field}`);
        }
      }
      return true;
    }),

  body("activeFilters")
    .notEmpty()
    .withMessage("Active filters are required")
    .isArray()
    .withMessage("Active filters must be an array"),

  body("filterValues")
    .notEmpty()
    .withMessage("Filter values are required")
    .isObject()
    .withMessage("Filter values must be an object")
    .custom((value) => {
      if (Array.isArray(value)) {
        throw new Error("Filter values must be an object, not an array");
      }
      return true;
    }),

  body("scope")
    .optional()
    .isString()
    .trim()
    .isIn(["belanja", "tematik", "general"])
    .withMessage("Scope must be one of: belanja, tematik, general"),
];

/**
 * Validation rules for updating a saved query
 */
export const validateUpdateSavedQuery = [
  body("name")
    .optional()
    .isString()
    .trim()
    .isLength({ min: 1, max: 255 })
    .withMessage("Query name must be between 1 and 255 characters"),

  body("description")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 1000 })
    .withMessage("Description must be less than 1000 characters"),
];

/**
 * Validation rules for getting saved queries with pagination and search
 */
export const validateGetSavedQueries = [
  query("page")
    .optional()
    .isInt({ min: 1 })
    .withMessage("Page must be a positive integer"),

  query("limit")
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage("Limit must be between 1 and 100"),

  query("search")
    .optional()
    .isString()
    .trim()
    .isLength({ min: 1, max: 255 })
    .withMessage("Search term must be between 1 and 255 characters"),

  query("scope")
    .optional()
    .isString()
    .trim()
    .isIn(["belanja", "tematik", "general"])
    .withMessage("Scope must be one of: belanja, tematik, general"),
];

/**
 * Validation rules for saved query ID parameter
 */
export const validateSavedQueryId = [
  param("id")
    .notEmpty()
    .withMessage("Query ID is required")
    .isUUID()
    .withMessage("Query ID must be a valid UUID"),
];

/**
 * Validation rules for bulk delete operations
 */
export const validateBulkDelete = [
  body("queryIds")
    .notEmpty()
    .withMessage("Query IDs are required")
    .isArray({ min: 1, max: 50 })
    .withMessage("Query IDs must be an array with 1-50 items")
    .custom((value) => {
      // Validate each ID is a UUID
      for (const id of value) {
        if (
          typeof id !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            id
          )
        ) {
          throw new Error("All query IDs must be valid UUIDs");
        }
      }
      return true;
    }),
];

/**
 * Custom validation for duplicate query names
 */
export const validateUniqueQueryName = async (req, res, next) => {
  try {
    const { SavedQuery } = await import("../models/index.js");
    const { name } = req.body;
    const userId = req.user.id;
    const queryId = req.params.id; // For updates

    if (!name) {
      return next(); // Skip if no name provided (handled by other validators)
    }

    // Include scope in uniqueness check
    let scope =
      (req.body &&
        typeof req.body.scope === "string" &&
        req.body.scope.trim()) ||
      undefined;
    if (!scope && queryId) {
      const existing = await SavedQuery.findByPk(queryId);
      scope = existing?.scope;
    }
    if (!scope) scope = "general";

    const whereClause = {
      user_id: userId,
      name: name.trim(),
      scope,
    };

    // For updates, exclude the current query from the check
    if (queryId) {
      const { Op } = await import("sequelize");
      whereClause.id = { [Op.ne]: queryId };
    }

    const existingQuery = await SavedQuery.findOne({ where: whereClause });

    if (existingQuery) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: [
          {
            field: "name",
            message: "A query with this name already exists",
            value: name,
          },
        ],
      });
    }

    next();
  } catch (error) {
    console.error("Error validating unique query name:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

/**
 * Middleware to handle validation errors
 */
export const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);

  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: errors.array().map((error) => ({
        field: error.path || error.param,
        message: error.msg,
        value: error.value,
      })),
    });
  }

  next();
};
