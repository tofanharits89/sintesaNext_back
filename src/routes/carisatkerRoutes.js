import express from "express";
import {
  getAllCarisatker,
  getCarisatkerByCode,
} from "../controllers/carisatkerController.js";
import { authenticate } from "../middleware/auth.js";
import {
  validateGetAllCarisatker,
  validateGetCarisatkerByCode,
  handleValidationErrors,
} from "../validators/carisatkerValidator.js";

const router = express.Router();

// Apply authentication middleware to all routes
router.use(authenticate);

/**
 * @route GET /api/v1/carisatker
 * @desc Get all carisatker with optional search
 * @access Private (requires authentication)
 * @query {string} search - Optional search term for kdsatker or nmsatker
 * @query {number} limit - Optional limit for results (default: 20, max: 100)
 */
router.get(
  "/",
  validateGetAllCarisatker,
  handleValidationErrors,
  getAllCarisatker
);

/**
 * @route GET /api/v1/carisatker/:kdsatker
 * @desc Get carisatker by specific code
 * @access Private (requires authentication)
 * @param {string} kdsatker - The carisatker code
 */
router.get(
  "/:kdsatker",
  validateGetCarisatkerByCode,
  handleValidationErrors,
  getCarisatkerByCode
);

export default router;
