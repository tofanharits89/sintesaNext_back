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
  getMbgRegencyRankings,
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
import { twelveHourCache } from "../../../middleware/cacheMiddleware.js";

const router = express.Router();

// All routes protected - 12h cache for daily data (Standardized)
router.get("/quick-stats", authenticate, twelveHourCache(), getQuickStats);
router.get("/mbg/quick-stats", authenticate, twelveHourCache(), getMbgQuickStats);
router.get("/mbg/map-stats", authenticate, twelveHourCache(), getMbgMapStats);
router.get("/mbg/map-choropleth", authenticate, twelveHourCache(), getMbgMapChoropleth);
router.get(
  "/mbg/penerima-by-regency",
  authenticate,
  twelveHourCache(),
  getPenerimaByRegency,
);
router.get(
  "/mbg/penerima-rankings",
  authenticate,
  twelveHourCache(),
  getMbgPenerimaRankings,
);
router.get("/mbg/province-rankings", authenticate, twelveHourCache(), getMbgProvRankings);
router.get("/mbg/regency-rankings", authenticate, twelveHourCache(), getMbgRegencyRankings);
router.get("/mbg/realisasi-bgn", authenticate, twelveHourCache(), getMbgRealisasiBgn);
router.get(
  "/mbg/sebaran-penerima",
  authenticate,
  twelveHourCache(),
  getMbgSebaranPenerima,
);
router.get(
  "/mbg/efektivitas-program",
  authenticate,
  twelveHourCache(),
  getMbgEfektivitasProgram,
);
router.get("/mbg/lokus-provinsi", authenticate, twelveHourCache(), getMbgLokusProvinsi);
router.get("/mbg/lokus-data", authenticate, twelveHourCache(), getMbgLokusData);
router.get("/mbg/lokus-export", authenticate, twelveHourCache(), getMbgLokusExport);
router.get(
  "/realisasi-per-jenis-belanja",
  authenticate,
  twelveHourCache(),
  getRealisasiPerJenisBelanja,
);
router.get(
  "/realisasi-kl-pagu-program-terbesar",
  authenticate,
  twelveHourCache(),
  getRealisasiKLPaguProgramTerbesar,
);
router.get(
  "/tren-realisasi-bulanan-per-jenis-belanja",
  authenticate,
  twelveHourCache(),
  getTrenRealisasiBulananPerJenisBelanja,
);
router.get(
  "/realisasi-kl-pagu-terbesar",
  authenticate,
  twelveHourCache(),
  getRealisasiKLPaguTerbesar,
);
router.get(
  "/persentase-realisasi-kl",
  authenticate,
  twelveHourCache(),
  getPersentaseRealisasiKL,
);
router.get(
  "/realisasi-kl-per-fungsi",
  authenticate,
  twelveHourCache(),
  getRealisasiKLPerFungsi,
);
router.get("/program-data", authenticate, twelveHourCache(), getProgramData);
router.get("/efisiensi", authenticate, twelveHourCache(), getEfisiensiData);

// OWID – NTP/NTN
router.get("/owid/ntp-kategori", authenticate, twelveHourCache(), getOwidNtpKategori);
router.get("/owid/ntp-provinsi", authenticate, twelveHourCache(), getOwidNtpProvinsi);
router.get("/owid/ntp-data", authenticate, twelveHourCache(), getOwidNtpData);
router.get("/owid/ntp-export", authenticate, twelveHourCache(), getOwidNtpExport);

// OWID – PDRB
router.get("/owid/pdrb-kategori", authenticate, twelveHourCache(), getOwidPdrbKategori);
router.get("/owid/pdrb-provinsi", authenticate, twelveHourCache(), getOwidPdrbProvinsi);
router.get("/owid/pdrb-data", authenticate, twelveHourCache(), getOwidPdrbData);
router.get("/owid/pdrb-export", authenticate, twelveHourCache(), getOwidPdrbExport);

// OWID – Komoditas
router.get(
  "/owid/komoditas-kategori",
  authenticate,
  twelveHourCache(),
  getOwidKomoditasKategori,
);
router.get(
  "/owid/komoditas-provinsi",
  authenticate,
  twelveHourCache(),
  getOwidKomoditasProvinsi,
);
router.get("/owid/komoditas-data", authenticate, twelveHourCache(), getOwidKomoditasData);
router.get(
  "/owid/komoditas-export",
  authenticate,
  twelveHourCache(),
  getOwidKomoditasExport,
);

// MBG – Petugas
router.get(
  "/mbg/petugas-provinsi",
  authenticate,
  getMbgPetugasProvinsi,
);
router.get("/mbg/petugas-data", authenticate, getMbgPetugasData);

// MBG – SPPG
router.get("/mbg/sppg-kanwil", authenticate, getMbgSppgKanwil);
router.get("/mbg/sppg-data", authenticate, getMbgSppgData);

// MBG – Unduh Data
router.get("/mbg/unduh-data", authenticate, getMbgUnduhData);

export default router;
