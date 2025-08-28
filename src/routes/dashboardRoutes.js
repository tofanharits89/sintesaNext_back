import express from "express";
import { getQuickStats, getRealisasiPerJenisBelanja } from "../controllers/dashboardController.js";
import { authenticate } from "../middleware/auth.js";

const router = express.Router();

console.log("🔧 Dashboard routes loaded successfully");

/**
 * @route GET /api/dashboard/quick-stats
 * @desc Get dashboard quick statistics (Jumlah DIPA, Pagu APBN, etc.)
 * @access Private (authenticated users)
 * @query kanwil - Optional kanwil filter
 */
router.get("/quick-stats", authenticate, getQuickStats);

/**
 * @route GET /api/dashboard/realisasi-per-jenis-belanja
 * @desc Get Realisasi per Jenis Belanja data for bar chart
 * @access Private (authenticated users)
 * @query kanwil - Optional kanwil filter
 */
router.get("/realisasi-per-jenis-belanja", authenticate, getRealisasiPerJenisBelanja);

export default router;