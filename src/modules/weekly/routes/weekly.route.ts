import express from "express";
import { authenticate } from "../../../middleware/auth.js";
import {
  getBelanjaNegaraWeekly,
  getPengeluaranPieChart,
  getPengeluaranBkpkTabel,
} from "../controller/weekly.controller.js";

const router = express.Router();

// GET /weekly/belanja-negara
router.get("/belanja-negara", authenticate, getBelanjaNegaraWeekly);

// GET /weekly/pengeluaran-akun/pie
router.get("/pengeluaran-akun/pie", authenticate, getPengeluaranPieChart);

// GET /weekly/pengeluaran-akun/tabel?tglAwal=YYYY-MM-DD&tglAkhir=YYYY-MM-DD
router.get("/pengeluaran-akun/tabel", authenticate, getPengeluaranBkpkTabel);

export default router;

