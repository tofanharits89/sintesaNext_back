import { Router } from "express";
import { getKkpKppn, getKkpMonitoringKppn, getKkpMonitoringKanwil, saveKendala, getKendala, kirimLaporan, getStatusLaporan, getKkpRefKppn } from "../controller/kkp.controller.js";
import { authenticate } from "../../../middleware/auth.js";

const router = Router();

router.get("/kppn", authenticate, getKkpKppn);
router.get("/kanwil/monitoring-kppn", authenticate, getKkpMonitoringKppn);
router.get("/kanwil/ref-kppn", authenticate, getKkpRefKppn);
router.get("/direktorat/monitoring-kanwil", authenticate, getKkpMonitoringKanwil);
router.get("/kendala", authenticate, getKendala);
router.post("/kendala", authenticate, saveKendala);
router.post("/kirim-laporan", authenticate, kirimLaporan);
router.get("/status-laporan", authenticate, getStatusLaporan);

export default router;
