import express from "express";
import { authenticate } from "../middleware/auth.js";
import {
  getQuickStats,
  getRealisasiPerJenisBelanja,
  getRealisasiKLPaguProgramTerbesar,
  getTrenRealisasiBulananPerJenisBelanja,
  getRealisasiKLPaguTerbesar,
  getPersentaseRealisasiKL,
  getRealisasiKLPerFungsi,
} from "../controllers/dashboardController.js";

const router = express.Router();

// All routes protected
router.get("/quick-stats", authenticate, getQuickStats);
router.get(
  "/realisasi-per-jenis-belanja",
  authenticate,
  getRealisasiPerJenisBelanja
);
router.get(
  "/realisasi-kl-pagu-program-terbesar",
  authenticate,
  getRealisasiKLPaguProgramTerbesar
);
router.get(
  "/tren-realisasi-bulanan-per-jenis-belanja",
  authenticate,
  getTrenRealisasiBulananPerJenisBelanja
);
router.get(
  "/realisasi-kl-pagu-terbesar",
  authenticate,
  getRealisasiKLPaguTerbesar
);
router.get(
  "/persentase-realisasi-kl",
  authenticate,
  getPersentaseRealisasiKL
);
router.get(
  "/realisasi-kl-per-fungsi",
  authenticate,
  getRealisasiKLPerFungsi
);

export default router;
