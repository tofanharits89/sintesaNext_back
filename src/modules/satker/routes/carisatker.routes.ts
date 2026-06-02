import express from "express";
import {
  getAllCarisatker,
  getCarisatkerByCode,
  getSatkerDipaDocuments,
  downloadSatkerDipaDocument,
  getSatkerDipaRevisions,
  proxySatudjaContent,
} from '../controllers/carisatker.controller.js';
import {
  fetchDipaRevisionsHtml,
  loginSatudja,
} from '../services/satudja.service.js';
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

// Debug: test SatuDJA login and return raw cookie info
router.get("/debug/satudja-login", async (req: any, res: any) => {
  try {
    const session = await loginSatudja();
    res.json({
      success: true,
      cookieKeys: Array.from(session.cookies.keys()),
      cookies: Object.fromEntries(session.cookies.entries()),
      expiresAt: new Date(session.expiresAt).toISOString(),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message });
  }
});

// Debug: fetch raw HTML from SatuDJA for given satker
// GET /debug/satudja-html?kddept=015&kdunit=08&kdsatker=527010
router.get("/debug/satudja-html", async (req: any, res: any) => {
  const { kddept, kdunit, kdsatker } = req.query;
  if (!kddept || !kdunit || !kdsatker) {
    return res.status(400).json({ message: "kddept, kdunit, kdsatker required" });
  }
  try {
    const html = await fetchDipaRevisionsHtml(String(kddept), String(kdunit), String(kdsatker));
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(html);
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message });
  }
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
 * @route GET /api/v1/satker/satudja-proxy?url=<encoded-url>
 * @desc Proxy request to SatuDJA (POK HTML, PDF, ADK download)
 * @access Private (requires authentication)
 */
router.get("/satudja-proxy", proxySatudjaContent);
router.post("/satudja-proxy", proxySatudjaContent);

/**
 * @route GET /api/v1/carisatker/:kdsatker
 * @desc Get carisatker by specific code
 * @access Private (requires authentication)
 * @param {string} kdsatker - The carisatker code
 */
router.get("/:kdsatker", validateGetCarisatkerByCode, handleValidationErrors, getCarisatkerByCode);

/**
 * @route GET /api/v1/satker/:kdsatker/dipa-revisions
 * @desc Get DIPA revision list from SatuDJA for a satker
 * @access Private (requires authentication)
 */
router.get("/:kdsatker/dipa-revisions", validateGetCarisatkerByCode, handleValidationErrors, getSatkerDipaRevisions);

export default router;

