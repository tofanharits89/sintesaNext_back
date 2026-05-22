import { body, param, query, validationResult } from "express-validator";

// Validation rules for creating a saved query
export const validateCreateSavedQuery = [
  body("name").notEmpty().withMessage("Query name is required").isString().trim().isLength({ min: 1, max: 255 }).withMessage("Query name must be between 1 and 255 characters"),
  body("description").optional().isString().trim().isLength({ max: 1000 }).withMessage("Description must be less than 1000 characters"),
  body("reportParams")
    .notEmpty().withMessage("Report parameters are required").isObject().withMessage("Report parameters must be an object")
    .custom((value: any) => {
      const requiredFields = ["tahun", "tipeLaporan", "pembulatan"];
      for (const field of requiredFields) if (!value[field]) throw new Error(`Report parameters must include ${field}`);
      return true;
    }),
  body("activeFilters").notEmpty().withMessage("Active filters are required").isArray().withMessage("Active filters must be an array"),
  body("filterValues")
    .notEmpty().withMessage("Filter values are required").isObject().withMessage("Filter values must be an object")
    .custom((value: any) => {
      if (Array.isArray(value)) throw new Error("Filter values must be an object, not an array");
      return true;
    }),
  // Allow all feature scopes including sp2d, revisi_dipa, and deviasi
  body("scope").optional().isString().trim().isIn(["belanja", "tematik", "general", "rkakl_detail", "kontrak", "up_tup", "penerimaan_pnbp", "sp2d", "revisi_dipa", "deviasi"]).withMessage("Scope must be one of: belanja, tematik, general, rkakl_detail, kontrak, up_tup, penerimaan_pnbp, sp2d, revisi_dipa, deviasi"),
];

// Validation rules for updating a saved query
export const validateUpdateSavedQuery = [
  body("name").optional().isString().trim().isLength({ min: 1, max: 255 }).withMessage("Query name must be between 1 and 255 characters"),
  body("description").optional().isString().trim().isLength({ max: 1000 }).withMessage("Description must be less than 1000 characters"),
];

// Validation rules for getting saved queries with pagination and search
export const validateGetSavedQueries = [
  query("page").optional().isInt({ min: 1 }).withMessage("Page must be a positive integer"),
  query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("Limit must be between 1 and 100"),
  query("search").optional().isString().trim().isLength({ min: 1, max: 255 }).withMessage("Search term must be between 1 and 255 characters"),
  // Allow all feature scopes including sp2d, revisi_dipa, and deviasi
  query("scope").optional().isString().trim().isIn(["belanja", "tematik", "general", "rkakl_detail", "kontrak", "up_tup", "penerimaan_pnbp", "sp2d", "revisi_dipa", "deviasi"]).withMessage("Scope must be one of: belanja, tematik, general, rkakl_detail, kontrak, up_tup, penerimaan_pnbp, sp2d, revisi_dipa, deviasi"),
];

// Validation rules for saved query ID parameter
export const validateSavedQueryId = [
  param("id").notEmpty().withMessage("Query ID is required").isUUID().withMessage("Query ID must be a valid UUID"),
];

// Validation rules for bulk delete operations
export const validateBulkDelete = [
  body("queryIds")
    .notEmpty().withMessage("Query IDs are required")
    .isArray({ min: 1, max: 50 }).withMessage("Query IDs must be an array with 1-50 items")
    .custom((value: any[]) => {
      const uuidRegex = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/;
      for (const id of value) {
        if (typeof id !== "string" || id.length === 0) {
          throw new Error("Each query ID must be a non-empty string");
        }
        if (!uuidRegex.test(id)) {
          throw new Error("Each query ID must be a valid UUID");
        }
      }
      return true;
    }),
];

// Custom validation for duplicate query names
export const validateUniqueQueryName = async (req: any, res: any, next: any) => {
  try {
    const { SavedQuery } = await import("../models/index.js");
    const { name } = req.body || {};
    const userId = req.user?.id;
    const queryId = req.params?.id;

    if (!name) return next();

    // Include scope in uniqueness check
    let scope = (req.body && typeof req.body.scope === "string" && req.body.scope.trim()) || undefined;
    if (!scope && queryId) {
      const existing = await SavedQuery.findByPk(queryId);
      // Cast to any to read instance attribute 'scope' (avoid clash with static Model.scope)
      const existingAny = existing as any;
      scope = (existingAny?.scope as string | undefined);
    }
    if (!scope) scope = "general";

    const whereClause: any = { user_id: userId, name: String(name).trim(), scope };

    // For updates, exclude the current query from the check
    if (queryId) {
      const { Op } = await import("sequelize");
      whereClause.id = { [Op.ne]: queryId };
    }

    const existingQuery = await SavedQuery.findOne({ where: whereClause });
    if (existingQuery) {
      return res.status(400).json({ success: false, message: "Validation failed", errors: [{ field: "name", message: "A query with this name already exists", value: name }] });
    }

    next();
  } catch (error) {
    
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

// Middleware to handle validation errors
export const handleValidationErrors = (req: any, res: any, next: any) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: errors.array().map((error: any) => ({ field: error.path || error.param, message: error.msg, value: error.value })),
    });
  }
  next();
};

