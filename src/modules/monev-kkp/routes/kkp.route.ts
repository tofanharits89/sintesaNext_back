import { Router } from "express";
import {
  getKkpKppn,
  getKkpMonitoringKppn,
  getKkpMonitoringKanwil,
  getKkpRefKppn,
  getKkpRefKanwil,
  getTransaksiKkp,
  getTagihanKkp,
  getKartuKkp,
  getKkpSankeyData,
  getKkpDataTransaksi,
  getKkpDashboard,
} from "../controller/kkp.monitoring.controller.js";
import {
  kirimLaporan,
  kirimLaporanKanwil,
  getStatusLaporan,
  getStatusLaporanKanwil,
  resetLaporanKppn,
} from "../controller/kkp.submission.controller.js";
import {
  saveKendala,
  getKendala,
  getKkpSatkerDetail,
  saveKkpSatkerDetail,
  deleteKendala,
} from "../controller/kkp.satker.controller.js";
import { authenticate } from "../../../middleware/auth.js";

const router = Router();

router.get("/kppn", authenticate, getKkpKppn);
router.get("/dashboard", authenticate, getKkpDashboard);
router.get("/kanwil/monitoring-kppn", authenticate, getKkpMonitoringKppn);
router.get("/kanwil/ref-kppn", authenticate, getKkpRefKppn);
router.get("/kanwil/ref-kanwil", authenticate, getKkpRefKanwil);
router.get("/transaksi-kkp", authenticate, getTransaksiKkp);
router.get("/tagihan-kkp", authenticate, getTagihanKkp);
router.get("/kartu-kkp", authenticate, getKartuKkp);
router.get("/sankey-data", authenticate, getKkpSankeyData);
router.get("/direktorat/monitoring-kanwil", authenticate, getKkpMonitoringKanwil);
router.get("/direktorat/data-transaksi", authenticate, getKkpDataTransaksi);
router.get("/kendala", authenticate, getKendala);
router.post("/kendala", authenticate, saveKendala);
router.delete("/kendala", authenticate, deleteKendala);
router.post("/kirim-laporan", authenticate, kirimLaporan);
router.post("/kirim-laporan-kanwil", authenticate, kirimLaporanKanwil);
router.get("/status-laporan", authenticate, getStatusLaporan);
router.get("/status-laporan-kanwil", authenticate, getStatusLaporanKanwil);
router.post("/reset-laporan-kppn", authenticate, resetLaporanKppn);
router.get("/satker-detail", authenticate, getKkpSatkerDetail);
router.post("/satker-detail", authenticate, saveKkpSatkerDetail);

export default router;
