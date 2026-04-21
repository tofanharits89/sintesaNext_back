import express from "express";
import { authenticate } from "../../../middleware/auth.js";
import {
  getQuickStats,
  getMbgQuickStats,
  getMbgMapStats,
  getMbgMapChoropleth,
  getPenerimaByRegency,
  getMbgPenerimaRankings,
  getMbgProvRankings,
  getMbgRealisasiBgn,
  getMbgSebaranPenerima,
  getMbgEfektivitasProgram,
  getMbgLokusProvinsi,
  getMbgLokusData,
  getMbgLokusExport,
  getRealisasiPerJenisBelanja,
  getRealisasiKLPaguProgramTerbesar,
  getTrenRealisasiBulananPerJenisBelanja,
  getRealisasiKLPaguTerbesar,
  getPersentaseRealisasiKL,
  getRealisasiKLPerFungsi,
  getProgramData,
  getEfisiensiData,
} from "../controllers/dashboard.controller.js";
import { dailyPrivateAlignedCache } from "../../../middleware/cacheMiddleware.js";

const router = express.Router();

// All routes protected - 24h cache for daily data
router.get("/quick-stats", authenticate, dailyPrivateAlignedCache(), getQuickStats);
router.get("/mbg/quick-stats", authenticate, dailyPrivateAlignedCache(), getMbgQuickStats);
router.get("/mbg/map-stats", authenticate, dailyPrivateAlignedCache(), getMbgMapStats);
router.get("/mbg/map-choropleth", authenticate, dailyPrivateAlignedCache(), getMbgMapChoropleth);
router.get(
  "/mbg/penerima-by-regency",
  authenticate,
  dailyPrivateAlignedCache(),
  getPenerimaByRegency,
);
router.get(
  "/mbg/penerima-rankings",
  authenticate,
  dailyPrivateAlignedCache(),
  getMbgPenerimaRankings,
);
router.get("/mbg/province-rankings", authenticate, dailyPrivateAlignedCache(), getMbgProvRankings);
router.get("/mbg/realisasi-bgn", authenticate, dailyPrivateAlignedCache(), getMbgRealisasiBgn);
router.get(
  "/mbg/sebaran-penerima",
  authenticate,
  dailyPrivateAlignedCache(),
  getMbgSebaranPenerima,
);
router.get(
  "/mbg/efektivitas-program",
  authenticate,
  dailyPrivateAlignedCache(),
  getMbgEfektivitasProgram,
);
router.get("/mbg/lokus-provinsi", authenticate, dailyPrivateAlignedCache(), getMbgLokusProvinsi);
router.get("/mbg/lokus-data", authenticate, dailyPrivateAlignedCache(), getMbgLokusData);
router.get("/mbg/lokus-export", authenticate, dailyPrivateAlignedCache(), getMbgLokusExport);
router.get(
  "/realisasi-per-jenis-belanja",
  authenticate,
  dailyPrivateAlignedCache(),
  getRealisasiPerJenisBelanja,
);
router.get(
  "/realisasi-kl-pagu-program-terbesar",
  authenticate,
  dailyPrivateAlignedCache(),
  getRealisasiKLPaguProgramTerbesar,
);
router.get(
  "/tren-realisasi-bulanan-per-jenis-belanja",
  authenticate,
  dailyPrivateAlignedCache(),
  getTrenRealisasiBulananPerJenisBelanja,
);
router.get(
  "/realisasi-kl-pagu-terbesar",
  authenticate,
  dailyPrivateAlignedCache(),
  getRealisasiKLPaguTerbesar,
);
router.get(
  "/persentase-realisasi-kl",
  authenticate,
  dailyPrivateAlignedCache(),
  getPersentaseRealisasiKL,
);
router.get(
  "/realisasi-kl-per-fungsi",
  authenticate,
  dailyPrivateAlignedCache(),
  getRealisasiKLPerFungsi,
);
router.get("/program-data", authenticate, dailyPrivateAlignedCache(), getProgramData);
router.get("/efisiensi", authenticate, dailyPrivateAlignedCache(), getEfisiensiData);

export default router;
