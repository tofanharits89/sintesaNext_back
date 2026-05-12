import express from "express";
import { authenticate } from "../../../middleware/auth.js";
import {
  getBelanjaNegaraWeekly,
  getPengeluaranPieChart,
  getPengeluaranBkpkTabel,
  getPengeluaranFungsiPie,
  getPengeluaranFungsiTabel,
  getRealisasiKl,
  getResumeTkdHeader,
  getResumeTkdBody,
  getProgresMbg,
  getSpasialMbg,
  getSpasialMbgPiePenerima,
  getSpasialMbgPieSppg,
  getSpasialMbgBarTop10,
} from "../controller/weekly.controller.js";

const router = express.Router();

// GET /weekly/belanja-negara
router.get("/belanja-negara", authenticate, getBelanjaNegaraWeekly);

// GET /weekly/pengeluaran-akun/pie
router.get("/pengeluaran-akun/pie", authenticate, getPengeluaranPieChart);

// GET /weekly/pengeluaran-akun/tabel?tglAwal=YYYY-MM-DD&tglAkhir=YYYY-MM-DD
router.get("/pengeluaran-akun/tabel", authenticate, getPengeluaranBkpkTabel);

// GET /weekly/pengeluaran-fungsi/pie
router.get("/pengeluaran-fungsi/pie", authenticate, getPengeluaranFungsiPie);

// GET /weekly/pengeluaran-fungsi/tabel
router.get("/pengeluaran-fungsi/tabel", authenticate, getPengeluaranFungsiTabel);

// GET /weekly/realisasi-kl
router.get("/realisasi-kl", authenticate, getRealisasiKl);

// GET /weekly/resume-tkd/header
router.get("/resume-tkd/header", authenticate, getResumeTkdHeader);

// GET /weekly/resume-tkd/body
router.get("/resume-tkd/body", authenticate, getResumeTkdBody);
// GET /weekly/progres-mbg
router.get("/progres-mbg", authenticate, getProgresMbg);

// GET /weekly/spasial-mbg?tglAwal=YYYY-MM-DD&tglAkhir=YYYY-MM-DD
router.get("/spasial-mbg", authenticate, getSpasialMbg);

// GET /weekly/spasial-mbg/pie-penerima
router.get("/spasial-mbg/pie-penerima", authenticate, getSpasialMbgPiePenerima);

// GET /weekly/spasial-mbg/pie-sppg
router.get("/spasial-mbg/pie-sppg", authenticate, getSpasialMbgPieSppg);

// GET /weekly/spasial-mbg/bar-top10
router.get("/spasial-mbg/bar-top10", authenticate, getSpasialMbgBarTop10);

export default router;

