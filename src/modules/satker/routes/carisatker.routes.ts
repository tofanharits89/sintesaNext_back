import express from "express";
import {
  getAllCarisatker,
  getCarisatkerByCode,
  getSatkerDipaDocuments,
  downloadSatkerDipaDocument,
} from '../controllers/carisatker.controller.js';
import { authenticate } from '../../../middleware/auth.js';
import {
  validateGetAllCarisatker,
  validateGetCarisatkerByCode,
  validateGetSatkerDipaDocuments,
  validateDownloadSatkerDipaDocument,
  handleValidationErrors,
} from '../../../validators/carisatkerValidator.js';

const router = express.Router();

// Apply authentication middleware to all routes
router.use(authenticate);

// Temporary debug endpoint
router.get("/debug/user", (req: any, res: any) => {
  res.json({
    success: true,
    user: req.user,
    userRole: req.user?.role,
    userId: req.user?.id,
    kdkanwil: req.user?.kdkanwil,
    kdkppn: req.user?.kdkppn,
  });
});

/**
 * @route GET /api/v1/carisatker
 * @desc Get all carisatker with optional search
 * @access Private (requires authentication)
 * @query {string} search - Optional search term for kdsatker or nmsatker
 * @query {number} limit - Optional limit for results (default: 20, max: 100)
 */
router.get("/", validateGetAllCarisatker, handleValidationErrors, getAllCarisatker);

/**
 * @route GET /api/v1/carisatker/:kdsatker/dipa-documents
 * @desc Get ADK/DIPA document metadata for a satker (all available years or one year)
 * @access Private (requires authentication)
 */
router.get(
  "/:kdsatker/dipa-documents",
  validateGetSatkerDipaDocuments,
  handleValidationErrors,
  getSatkerDipaDocuments,
);

/**
 * @route GET /api/v1/carisatker/:kdsatker/dipa-documents/download
 * @desc Download ADK/DIPA file for a satker document row
 * @access Private (requires authentication)
 */
router.get(
  "/:kdsatker/dipa-documents/download",
  validateDownloadSatkerDipaDocument,
  handleValidationErrors,
  downloadSatkerDipaDocument,
);

/**
 * @route GET /api/v1/carisatker/:kdsatker
 * @desc Get carisatker by specific code
 * @access Private (requires authentication)
 * @param {string} kdsatker - The carisatker code
 */
router.get("/:kdsatker", validateGetCarisatkerByCode, handleValidationErrors, getCarisatkerByCode);

export default router;

