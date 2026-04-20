import express from "express";
import { authenticate } from "../../../middleware/auth.js";
import { getRealisasiBgnSP2D, getRekapLokusMBG } from "../controller/mbg.controller.js";

const router = express.Router();

// GET /mbg/realisasi-sp2d?tglAwal=YYYY-MM-DD&tglAkhir=YYYY-MM-DD
router.get("/realisasi-sp2d", authenticate, getRealisasiBgnSP2D);

// GET /mbg/rekap-lokus?thang=2025
router.get("/rekap-lokus", authenticate, getRekapLokusMBG);

export default router;
