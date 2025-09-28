import express from "express";
import { authenticate } from "../middleware/auth.js";
import { DauTransaksiController } from "../domains/transfer-daerah/controllers/DauTransaksiController.js";
// Keep old imports for gradual migration
import {
  getRefJenisOptions,
  getRefKriteriaByJenis,
  getRefDasarPemotonganByKriteria,
  getKmkDauList,
  deleteKmkDau,
  createKmkDau,
} from "../controllers/transferDaerah.controller.js";

const router = express.Router();
const dauController = new DauTransaksiController();

router.use(authenticate);

// NEW: Migrated endpoints
router.get("/dau/transaksi", dauController.getDauTransaksi);
router.post("/dau/transaksi", dauController.createDauDetailTransaksi);
router.get("/dau/rekap/bulanan", dauController.getDauRekapBulanan);
router.get("/dau/rekap", dauController.getDauRekapByPemda);

// OLD: Keep existing endpoints during migration
router.get("/dau/ref/jenis", getRefJenisOptions);
router.get("/dau/ref/kriteria", getRefKriteriaByJenis);
router.get("/dau/ref/dasar-pemotongan", getRefDasarPemotonganByKriteria);
router.get("/dau/kmk", getKmkDauList);
router.delete("/dau/kmk/:id", deleteKmkDau);
router.post("/dau/kmk", createKmkDau);

export default router;