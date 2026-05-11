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
  getProgresMbg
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

export default router;

