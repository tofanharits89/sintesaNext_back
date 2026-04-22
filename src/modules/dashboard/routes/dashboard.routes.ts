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
  getOwidNtpKategori,
  getOwidNtpProvinsi,
  getOwidNtpData,
  getOwidNtpExport,
  getOwidPdrbKategori,
  getOwidPdrbProvinsi,
  getOwidPdrbData,
  getOwidPdrbExport,
  getOwidKomoditasKategori,
  getOwidKomoditasProvinsi,
  getOwidKomoditasData,
  getOwidKomoditasExport,
  getMbgPetugasProvinsi,
  getMbgPetugasData,
  getMbgSppgKanwil,
  getMbgSppgData,
  getMbgUnduhData,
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

// OWID – NTP/NTN
router.get("/owid/ntp-kategori", authenticate, dailyPrivateAlignedCache(), getOwidNtpKategori);
router.get("/owid/ntp-provinsi", authenticate, dailyPrivateAlignedCache(), getOwidNtpProvinsi);
router.get("/owid/ntp-data", authenticate, dailyPrivateAlignedCache(), getOwidNtpData);
router.get("/owid/ntp-export", authenticate, dailyPrivateAlignedCache(), getOwidNtpExport);

// OWID – PDRB
router.get("/owid/pdrb-kategori", authenticate, dailyPrivateAlignedCache(), getOwidPdrbKategori);
router.get("/owid/pdrb-provinsi", authenticate, dailyPrivateAlignedCache(), getOwidPdrbProvinsi);
router.get("/owid/pdrb-data", authenticate, dailyPrivateAlignedCache(), getOwidPdrbData);
router.get("/owid/pdrb-export", authenticate, dailyPrivateAlignedCache(), getOwidPdrbExport);

// OWID – Komoditas
router.get(
  "/owid/komoditas-kategori",
  authenticate,
  dailyPrivateAlignedCache(),
  getOwidKomoditasKategori,
);
router.get(
  "/owid/komoditas-provinsi",
  authenticate,
  dailyPrivateAlignedCache(),
  getOwidKomoditasProvinsi,
);
router.get("/owid/komoditas-data", authenticate, dailyPrivateAlignedCache(), getOwidKomoditasData);
router.get(
  "/owid/komoditas-export",
  authenticate,
  dailyPrivateAlignedCache(),
  getOwidKomoditasExport,
);

// MBG – Petugas
router.get(
  "/mbg/petugas-provinsi",
  authenticate,
  dailyPrivateAlignedCache(),
  getMbgPetugasProvinsi,
);
router.get("/mbg/petugas-data", authenticate, dailyPrivateAlignedCache(), getMbgPetugasData);

// MBG – SPPG
router.get("/mbg/sppg-kanwil", authenticate, dailyPrivateAlignedCache(), getMbgSppgKanwil);
router.get("/mbg/sppg-data", authenticate, dailyPrivateAlignedCache(), getMbgSppgData);

// MBG – Unduh Data
router.get("/mbg/unduh-data", authenticate, getMbgUnduhData);

export default router;
