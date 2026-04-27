import express from "express";
import { authenticate } from "../../../middleware/auth.js";
import {
  getRealisasiBgnSP2D,
  getRekapLokusMBG,
  getUnduhDataMBG,
} from "../controller/mbg.controller.js";
import { KertasKerjaController } from "../controller/kertas-kerja.controller.js";

const router = express.Router();

// GET /mbg/realisasi-sp2d?tglAwal=YYYY-MM-DD&tglAkhir=YYYY-MM-DD
router.get("/realisasi-sp2d", authenticate, getRealisasiBgnSP2D);

// GET /mbg/rekap-lokus?thang=2025
router.get("/rekap-lokus", authenticate, getRekapLokusMBG);

// GET /mbg/unduh-data?tabel=a_mbg_sppg_2026&dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD
router.get("/unduh-data", authenticate, getUnduhDataMBG);

// POST /mbg/kertas-kerja/fetch
router.post("/kertas-kerja/fetch", authenticate, KertasKerjaController.fetchData);

export default router;
