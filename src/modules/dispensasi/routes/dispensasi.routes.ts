import express, { Router } from "express";
import { authenticate } from "../../../middleware/auth";
import {
  tayangDispensasi,
  tayangKontrak,
  tayangTup,
  tayangMonitoring,
  SimpanDispensasi,
  SimpanDispensasiKontrak,
  SimpanDispensasiTup,
  SimpanSPM,
  SimpanLampiranKontrak,
  SimpanLampiranTup,
  SimpanUploadSPM,
  SimpanUploadKontrak,
  SimpanUploadTup,
  hapusspm,
  hapuskontrak,
  hapustup,
  dispspm,
  dispkontrak,
  disptup,
  downloadFileDispen,
  downloadFileDispenKontrak,
  downloadFileDispenTup,
  cariSatker,
} from "../controllers/dispensasi-kppn";

const router: Router = express.Router();

// Apply authentication middleware to all routes
router.use(authenticate);

// === DISPENSASI SPM ROUTES ===
router.get("/tayang-dispensasi", (req, res) => tayangDispensasi(req, res));
router.post("/simpan-dispensasi", (req, res) => SimpanDispensasi(req, res));
router.get("/monitoring", (req, res) => tayangMonitoring(req, res));

// SPM Lampiran Routes
router.post("/simpan-spm", (req, res) => SimpanSPM(req, res));
router.delete("/spm/:id/:id_dispensasi", (req, res) => hapusspm(req, res));
router.delete("/dispspm/:id", (req, res) => dispspm(req, res));
router.post("/upload-spm", (req, res) => SimpanUploadSPM(req, res));
router.get("/download-spm/:id", (req, res) => downloadFileDispen(req, res));

// === DISPENSASI KONTRAK ROUTES ===
router.get("/tayang-kontrak", (req, res) => tayangKontrak(req, res));
router.post("/simpan-kontrak", (req, res) => SimpanDispensasiKontrak(req, res));
router.post("/simpan-lampiran-kontrak", (req, res) => SimpanLampiranKontrak(req, res));
router.delete("/kontrak/:id/:id_dispensasi", (req, res) => hapuskontrak(req, res));
router.delete("/dispkontrak/:id", (req, res) => dispkontrak(req, res));
router.post("/upload-kontrak", (req, res) => SimpanUploadKontrak(req, res));
router.get("/download-kontrak/:id", (req, res) => downloadFileDispenKontrak(req, res));

// === DISPENSASI TUP ROUTES ===
router.get("/tayang-tup", (req, res) => tayangTup(req, res));
router.post("/simpan-tup", (req, res) => SimpanDispensasiTup(req, res));
router.post("/simpan-lampiran-tup", (req, res) => SimpanLampiranTup(req, res));
router.delete("/tup/:id/:id_dispensasi", (req, res) => hapustup(req, res));
router.delete("/disptup/:id", (req, res) => disptup(req, res));
router.post("/upload-tup", (req, res) => SimpanUploadTup(req, res));
router.get("/download-tup/:id", (req, res) => downloadFileDispenTup(req, res));

// === UTILITY ROUTES ===
router.get("/cari-satker", (req, res) => cariSatker(req, res));

export default router;
