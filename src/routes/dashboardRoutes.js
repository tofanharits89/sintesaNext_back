import express from "express";
import {
  getQuickStats,
  getRealisasiPerJenisBelanja,
  getRealisasiKLPaguTerbesar,
  getRealisasiKLPaguProgramTerbesar,
  getTrenRealisasiBulananPerJenisBelanja,
  getPersentaseRealisasiKL,
} from "../controllers/dashboardController.js";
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
router.get(
  "/realisasi-per-jenis-belanja",
  authenticate,
  getRealisasiPerJenisBelanja
);

/**
 * @route GET /api/dashboard/realisasi-kl-pagu-terbesar
 * @desc Get Realisasi K/L dengan Pagu DIPA Terbesar data for bar chart
 * @access Private (authenticated users)
 * @query kanwil - Optional kanwil filter
 */
router.get(
  "/realisasi-kl-pagu-terbesar",
  authenticate,
  getRealisasiKLPaguTerbesar
);

/**
 * @route GET /api/dashboard/realisasi-kl-pagu-program-terbesar
 * @desc Get Realisasi K/L dengan Pagu Program Terbesar data for bar chart
 * @access Private (authenticated users)
 * @query kanwil - Optional kanwil filter
 */
router.get(
  "/realisasi-kl-pagu-program-terbesar",
  authenticate,
  getRealisasiKLPaguProgramTerbesar
);

/**
 * @route GET /api/dashboard/tren-realisasi-bulanan-per-jenis-belanja
 * @desc Get Tren Realisasi Bulanan Per Jenis Belanja data for line chart
 * @access Private (authenticated users)
 * @query kanwil - Optional kanwil filter
 */
router.get(
  "/tren-realisasi-bulanan-per-jenis-belanja",
  authenticate,
  getTrenRealisasiBulananPerJenisBelanja
);

/**
 * @route GET /api/dashboard/persentase-realisasi-kl
 * @desc Get Persentase Realisasi K/L data for single bar chart
 * @access Private (authenticated users)
 * @query kanwil - Optional kanwil filter
 */
router.get("/persentase-realisasi-kl", authenticate, getPersentaseRealisasiKL);

export default router;
