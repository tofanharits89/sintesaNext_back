import express from "express";
import { authenticate } from "../middleware/auth.js";
import {
  getKmkDauList,
  getKmkPenundaanList,
  getKmkPotonganList,
  getKmkPemotonganList,
  getDasarPenundaanOptions,
} from "../controllers/transferDaerahController.js";

const router = express.Router();

// Protect all routes
router.use(authenticate);

// GET /api/v1/transfer-daerah/dau/kmk
router.get("/dau/kmk", getKmkDauList);

// GET /api/v1/transfer-daerah/dau/kmk/penundaan
router.get("/dau/kmk/penundaan", getKmkPenundaanList);

// GET /api/v1/transfer-daerah/dau/kmk/penundaan/dasar (distinct no_kmk options)
router.get("/dau/kmk/penundaan/dasar", getDasarPenundaanOptions);

// GET /api/v1/transfer-daerah/dau/kmk/potongan?no_kmk=...&thang=...
router.get("/dau/kmk/potongan", getKmkPotonganList);

// GET /api/v1/transfer-daerah/dau/kmk/pemotongan?no_kmk=...
router.get("/dau/kmk/pemotongan", getKmkPemotonganList);

export default router;
