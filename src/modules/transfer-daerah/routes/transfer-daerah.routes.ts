import express from "express";
import { authenticate } from '../../../middleware/auth.js';
import { DauTransaksiController } from '../../../domains/transfer-daerah/controllers/DauTransaksiController.js';
// Keep old imports for gradual migration
import {
  getRefJenisOptions,
  getRefKriteriaByJenis,
  getRefDasarPemotonganByKriteria,
  getRefKodeAkunOptions,
  getKmkDauList,
  deleteKmkDau,
  createKmkDau,
  // Penundaan/Pencabutan flows (restored from backup)
  getKmkPenundaanList,
  createKmkCabut,
  getDasarPenundaanOptions,
  getDasarPencabutanOptions,
  getKmkPencabutanByNoKmk,
  getKppnByNoKmk,
  getKabKotaByNoKmk,
  getKmkPotonganList,
  getKmkPemotonganList,
  deleteKmkPenundaan,
  getDauPenundaanCabutByPemda,
} from '../controllers/transfer-daerah.controller.js';

const router = express.Router();
const dauController = new DauTransaksiController();

router.use(authenticate);

// NEW: Migrated endpoints
router.get("/dau/transaksi", dauController.getDauTransaksi);
router.post("/dau/transaksi", dauController.createDauDetailTransaksi);
router.get("/dau/rekap/bulanan", dauController.getDauRekapBulanan);
router.get("/dau/penundaan-cabut", getDauPenundaanCabutByPemda);
router.get("/dau/rekap", dauController.getDauRekapByPemda);

// OLD: Keep existing endpoints during migration
router.get("/dau/ref/jenis", getRefJenisOptions);
router.get("/dau/ref/kriteria", getRefKriteriaByJenis);
router.get("/dau/ref/dasar-pemotongan", getRefDasarPemotonganByKriteria);
router.get("/dau/ref/kode-akun", getRefKodeAkunOptions);
router.get("/dau/kmk", getKmkDauList);
router.delete("/dau/kmk/:id", deleteKmkDau);
router.post("/dau/kmk", createKmkDau);

// Restored: KMK Penundaan / Pencabutan / Options
router.get("/dau/kmk/penundaan", getKmkPenundaanList);
router.post("/dau/kmk/penundaan", createKmkCabut);
router.get("/dau/kmk/penundaan/dasar", getDasarPenundaanOptions);
router.get("/dau/kmk/pencabutan/dasar", getDasarPencabutanOptions);
router.get("/dau/kmk/pencabutan", getKmkPencabutanByNoKmk);
router.get("/dau/kmk/penundaan/kppn", getKppnByNoKmk);
router.get("/dau/kmk/penundaan/kabkota", getKabKotaByNoKmk);
router.get("/dau/kmk/potongan", getKmkPotonganList);
router.get("/dau/kmk/pemotongan", getKmkPemotonganList);
router.delete("/dau/kmk/penundaan/:id", deleteKmkPenundaan);

export default router;
