import express from "express";
import fs from "fs";
import path from "path";
import multer from "multer";
import http from "http";
import https from "https";
import { authenticate } from "../middleware/auth.js";
import {
  getDauTransaksi,
  createDauDetailTransaksi,
  getDauRekapBulanan,
  getDauPenundaanCabutByPemda,
  getDauRekapByPemda,
  getRefJenisOptions,
  getRefKriteriaByJenis,
  getRefDasarPemotonganByKriteria,
  getRefKodeAkunOptions,
  getKmkDauList,
  deleteKmkDau,
  createKmkDau,
  // KMK Penundaan/Pencabutan flows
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
} from "../controllers/transferDaerahController.js";

const router = express.Router();

// --- Public file/proxy endpoints (no auth) ---
const KMK_DIR = process.env.KMK_UPLOAD_DIR || (process.platform === "win32" ? "D:\\KMK" : "/KMK");
try {
  if (!fs.existsSync(KMK_DIR)) fs.mkdirSync(KMK_DIR, { recursive: true });

  // Serve uploaded PDF by filename
  router.options("/dau/kmk/file/:filename", (req: any, res: any) => {
    const origin = req.headers.origin || "*";
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Vary", "Origin");
    res.header("Access-Control-Allow-Credentials", "true");
    res.header("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Authorization, Content-Type");
    return res.sendStatus(204);
  });
  router.get("/dau/kmk/file/:filename", (req: any, res: any) => {
    const file = path.join(KMK_DIR, String(req.params.filename || ""));
    const origin = req.headers.origin || "*";
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Vary", "Origin");
    res.header("Access-Control-Allow-Credentials", "true");
    res.header("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Authorization, Content-Type");
    if (!fs.existsSync(file))
      return res.status(404).json({ success: false, message: "File not found" });
    res.setHeader("Content-Type", "application/pdf");
    fs.createReadStream(file).pipe(res);
  });

  // Stream by base name without .pdf (for nicer URL)
  router.get("/dau/kmk/file/stream/:base", (req: any, res: any) => {
    const base = String(req.params.base || "");
    const candidate = path.join(KMK_DIR, `${base}.pdf`);
    const origin = req.headers.origin || "*";
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Vary", "Origin");
    res.header("Access-Control-Allow-Credentials", "true");
    res.header("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Authorization, Content-Type");
    if (!fs.existsSync(candidate))
      return res.status(404).json({ success: false, message: "File not found" });
    res.setHeader("Content-Type", "application/pdf");
    fs.createReadStream(candidate).pipe(res);
  });

  // Proxy with filename in URL (for better viewer titles)
  router.get("/dau/kmk/file/proxy/:name", (req: any, res: any) => {
    try {
      const origin = req.headers.origin || "*";
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Vary", "Origin");
      res.header("Access-Control-Allow-Credentials", "true");
      res.header("Access-Control-Allow-Methods", "GET, OPTIONS");
      res.header("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.removeHeader("X-Frame-Options");
      res.setHeader("X-Frame-Options", "");
      res.setHeader(
        "Content-Security-Policy",
        [
          "default-src 'self'",
          "img-src 'self' data: blob:",
          "style-src 'self' 'unsafe-inline'",
          "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
          "font-src 'self' data:",
          "frame-ancestors 'self' http://localhost:3000 http://127.0.0.1:3000 http://localhost:5173 http://127.0.0.1:5173",
        ].join("; "),
      );
      const url = String(req.query.url || "");
      if (!url) return res.status(400).json({ success: false, message: "Missing url query" });
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        return res.status(400).json({ success: false, message: "Invalid url" });
      }
      const isHttps = parsed.protocol === "https:";
      const lib = isHttps ? https : http;
      lib
        .get(parsed, (r) => {
          if (r.statusCode && r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
            res.redirect(r.headers.location);
            return;
          }
          if (r.statusCode !== 200) {
            res.status(r.statusCode || 500).end();
            return;
          }
          const ct = r.headers["content-type"] || "application/pdf";
          res.setHeader("Content-Type", Array.isArray(ct) ? ct[0] : ct);
          r.pipe(res);
        })
        .on("error", () => res.status(502).end());
    } catch (e) {
      return res.status(500).json({ success: false, message: "Proxy failed" });
    }
  });

  // Generic proxy without filename
  router.get("/dau/kmk/file/proxy", (req: any, res: any) => {
    try {
      const origin = req.headers.origin || "*";
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Vary", "Origin");
      res.header("Access-Control-Allow-Credentials", "true");
      res.header("Access-Control-Allow-Methods", "GET, OPTIONS");
      res.header("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.removeHeader("X-Frame-Options");
      res.setHeader("X-Frame-Options", "");
      const url = String(req.query.url || "");
      if (!url) return res.status(400).json({ success: false, message: "Missing url query" });
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        return res.status(400).json({ success: false, message: "Invalid url" });
      }
      const isHttps = parsed.protocol === "https:";
      const lib = isHttps ? https : http;
      lib
        .get(parsed, (r) => {
          if (r.statusCode && r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
            res.redirect(r.headers.location);
            return;
          }
          if (r.statusCode !== 200) {
            res.status(r.statusCode || 500).end();
            return;
          }
          const ct = r.headers["content-type"] || "application/pdf";
          res.setHeader("Content-Type", Array.isArray(ct) ? ct[0] : ct);
          r.pipe(res);
        })
        .on("error", () => res.status(502).end());
    } catch (e) {
      return res.status(500).json({ success: false, message: "Proxy failed" });
    }
  });
} catch {}

// --- Protected endpoints ---
router.use(authenticate);

// DAU transaksi
router.get("/dau/transaksi", getDauTransaksi);
router.post("/dau/transaksi", createDauDetailTransaksi);

// Rekap & Penundaan/Pencabutan
router.get("/dau/rekap/bulanan", getDauRekapBulanan);
router.get("/dau/penundaan-cabut", getDauPenundaanCabutByPemda);
router.get("/dau/rekap", getDauRekapByPemda);

// Reference endpoints
router.get("/dau/ref/jenis", getRefJenisOptions);
router.get("/dau/ref/kriteria", getRefKriteriaByJenis);
router.get("/dau/ref/dasar-pemotongan", getRefDasarPemotonganByKriteria);
router.get("/dau/ref/kode-akun", getRefKodeAkunOptions);

// KMK list, delete, upload
router.get("/dau/kmk", getKmkDauList);
router.delete("/dau/kmk/:id", deleteKmkDau);

// KMK Penundaan / Pencabutan / Options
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

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, KMK_DIR),
  filename: (req, file, cb) => {
    // Extract form data from request body
    const thang = req.body?.thang || 'unknown';
    const jenis = req.body?.jenis || 'unknown';
    const kriteria = req.body?.kriteria || 'unknown';
    
    // Generate date in YYYY_MM_DD format
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const dateStr = `${year}_${month}_${day}`;
    
    // Generate 6 random numbers
    const randomNum = Math.floor(100000 + Math.random() * 900000);
    
    // Create filename: file_{thang}_{jenis}_{kriteria}_{date}_{randomNum}.pdf
    const name = `file_${thang}_${jenis}_${kriteria}_${dateStr}_${randomNum}.pdf`;
    cb(null, name);
  },
});
const upload = multer({ storage });
router.post("/dau/kmk", upload.single("file"), createKmkDau);

export default router;
