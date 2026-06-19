import express from "express";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import { authenticate } from "../../../middleware/auth.js";
import penilaianIkuRoutes from "./penilaian-iku.routes.js";
import omspanRoutes from "./omspan.routes.js";
import { getDatasetQuery } from "../controllers/dataset.controller.js";
// Keep old imports for gradual migration
import {
  getProyeksiTkdList,
  getProyeksiTkdRefKppnOptions,
  getProyeksiTkdRefSatkerOptions,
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
  createRekamPenundaan,
  getAlokasiBuilananPerDaerah,
  getDauPenundaanCabutByPemda,
  // Domain migrated endpoints
  getDauTransaksi,
  createDauDetailTransaksi,
  getDauRekapBulanan,
  getDauRekapBulananPerAkun,
  getDauRekapByPemda,
  getPencabutanPenundaanOptions,
  getUploadLaporanKeuanganKppn,
  getUploadLaporanKeuanganKppnFile,
  deleteUploadLaporanKeuanganKppn,
  getUploadLaporanMonevKppn,
  getUploadLaporanMonevKppnFile,
  deleteUploadLaporanMonevKppn,
  getUploadLaporanMonevKanwil,
  getUploadLaporanRefKanwilOptions,
  getUploadLaporanMonevKanwilFile,
  deleteUploadLaporanMonevKanwil,
} from "../controllers/transfer-daerah.controller.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure uploads directory exists
const uploadsDir = path.resolve(process.cwd(), "uploads", "KMK");
const legacyUploadsDir = path.resolve("G:/KMK");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    // Generate filename: file-kmk-YYYYMMDD-HHMMSS-XXXXXX.pdf
    const now = new Date();
    const date = now.toISOString().split("T")[0].replace(/-/g, ""); // YYYYMMDD
    const time = now.toTimeString().split(" ")[0].replace(/:/g, ""); // HHMMSS
    const random = Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, "0"); // 6 random digits
    const ext = path.extname(file.originalname);
    cb(null, `file-kmk-${date}-${time}-${random}${ext}`);
  },
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (req, file, cb) => {
    // Only accept PDF files
    if (file.mimetype === "application/pdf") {
      cb(null, true);
    } else {
      cb(new Error("Only PDF files are allowed"));
    }
  },
});

const router = express.Router();

router.use(authenticate);

// IKU Penilaian sub-router (monev kanwil & lk kppn)
router.use("/iku", penilaianIkuRoutes);

// OMSPAN sub-router (rekonsilisasi data DAU vs OMSPAN)
router.use("/omspan", omspanRoutes);

// Download Dataset - read-only query endpoint for filter options and data
router.get("/dataset/query", getDatasetQuery);

router.get("/proyeksi-tkd", getProyeksiTkdList);
router.get("/proyeksi-tkd/ref/kppn", getProyeksiTkdRefKppnOptions);
router.get("/proyeksi-tkd/ref/satker", getProyeksiTkdRefSatkerOptions);

// Serve uploaded KMK files
router.get("/dau/kmk/file/:filename", (req, res) => {
  const filename = req.params.filename;
  const filePath = path.join(uploadsDir, filename);
  const legacyFilePath = path.join(legacyUploadsDir, filename);

  if (fs.existsSync(filePath)) {
    res.sendFile(filePath);
  } else if (fs.existsSync(legacyFilePath)) {
    res.sendFile(legacyFilePath);
  } else {
    res.status(404).json({ success: false, message: "File not found" });
  }
});

// Migrated endpoints (now using module controller functions)
router.get("/dau/transaksi", getDauTransaksi);
router.post("/dau/transaksi", createDauDetailTransaksi);
router.get("/dau/rekap/bulanan", getDauRekapBulanan);
router.get("/dau/rekap/bulanan/per-akun", getDauRekapBulananPerAkun);
router.get("/dau/pencabutan-penundaan/options", getPencabutanPenundaanOptions);
router.get("/dau/penundaan-cabut", getDauPenundaanCabutByPemda);
router.get("/dau/rekap", getDauRekapByPemda);
router.get("/upload-laporan/kppn/keuangan", getUploadLaporanKeuanganKppn);
router.get("/upload-laporan/kppn/keuangan/file/:id", getUploadLaporanKeuanganKppnFile);
router.delete("/upload-laporan/kppn/keuangan/:id", deleteUploadLaporanKeuanganKppn);
router.get("/upload-laporan/kppn/monev", getUploadLaporanMonevKppn);
router.get("/upload-laporan/kppn/monev/file/:id", getUploadLaporanMonevKppnFile);
router.delete("/upload-laporan/kppn/monev/:id", deleteUploadLaporanMonevKppn);
router.get("/upload-laporan/kanwil/monev", getUploadLaporanMonevKanwil);
router.get("/upload-laporan/ref/kanwil", getUploadLaporanRefKanwilOptions);
router.get("/upload-laporan/kanwil/monev/file/:id", getUploadLaporanMonevKanwilFile);
router.delete("/upload-laporan/kanwil/monev/:id", deleteUploadLaporanMonevKanwil);

// OLD: Keep existing endpoints during migration
router.get("/dau/ref/jenis", getRefJenisOptions);
router.get("/dau/ref/kriteria", getRefKriteriaByJenis);
router.get("/dau/ref/dasar-pemotongan", getRefDasarPemotonganByKriteria);
router.get("/dau/ref/kode-akun", getRefKodeAkunOptions);
router.get("/dau/kmk", getKmkDauList);
router.delete("/dau/kmk/:id", deleteKmkDau);
router.post("/dau/kmk", upload.single("file"), createKmkDau);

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
router.post("/dau/kmk/rekam-penundaan", createRekamPenundaan);
router.get("/dau/alokasi-bulanan", getAlokasiBuilananPerDaerah);

export default router;
