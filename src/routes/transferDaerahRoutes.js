import express from "express";
import multer from "multer";
import fs from "fs";
import path from "path";
import { authenticate } from "../middleware/auth.js";
import http from "http";
import https from "https";
import {
  getKmkDauList,
  getKmkPenundaanList,
  getKmkPotonganList,
  getKmkPemotonganList,
  getDasarPenundaanOptions,
  getDasarPencabutanOptions,
  getKmkPencabutanByNoKmk,
  getKppnByNoKmk,
  getKabKotaByNoKmk,
  createKmkDau,
  deleteKmkDau,
  createKmkCabut,
  getDauTransaksi,
  getDauRekapBulanan,
  getDauPenundaanCabutByPemda,
  getDauRekapByPemda,
  getRefJenisOptions,
  getRefKriteriaByJenis,
  getRefDasarPemotonganByKriteria,
  getRefKodeAkunOptions,
  createDauDetailTransaksi,
} from "../controllers/transferDaerahController.js";

const router = express.Router();

// Setup KMK directory early so we can expose public file routes without auth
const KMK_DIR = process.env.KMK_UPLOAD_DIR || (process.platform === "win32" ? "D:\\KMK" : "/KMK");
try {
  if (!fs.existsSync(KMK_DIR)) fs.mkdirSync(KMK_DIR, { recursive: true });

  // Proxy variant that includes a filename in the path for better titles in viewers
  router.get("/dau/kmk/file/proxy/:name", (req, res) => {
    try {
      const origin = req.headers.origin || "*";
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Vary", "Origin");
      res.header("Access-Control-Allow-Credentials", "true");
      res.header("Access-Control-Allow-Methods", "GET, OPTIONS");
      res.header("Access-Control-Allow-Headers", "Authorization, Content-Type");

      // Allow embedding proxied PDFs in iframe from local frontends
      res.removeHeader("X-Frame-Options");
      res.setHeader("X-Frame-Options", "");
      res.setHeader(
        "Content-Security-Policy",
        [
          "default-src 'self'",
          "frame-ancestors 'self' http://localhost:3000 http://127.0.0.1:3000 http://localhost:5173 http://127.0.0.1:5173",
        ].join("; "),
      );

      const target = String(req.query.url || "");
      if (!target) return res.status(400).json({ success: false, message: "Missing url query" });
      let parsed;
      try {
        parsed = new URL(target);
      } catch {
        return res.status(400).json({ success: false, message: "Invalid url" });
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return res.status(400).json({ success: false, message: "Unsupported protocol" });
      }

      const insecure = String(req.query.insecure || "") === "1";
      const providedName = (req.params.name || "").toString().replace(/"/g, "");
      const filenameFromPath = (
        parsed.pathname.split("/").filter(Boolean).pop() || "file.pdf"
      ).replace(/"/g, "");
      const finalName = providedName || filenameFromPath;

      const fetchWithRedirects = (urlObj, depth = 0) => {
        if (depth > 5) {
          return res.status(508).json({ success: false, message: "Too many redirects" });
        }
        const client = urlObj.protocol === "https:" ? https : http;
        const upstream = client.get(
          urlObj,
          urlObj.protocol === "https:" && insecure ? { rejectUnauthorized: false } : undefined,
          (upRes) => {
            const status = upRes.statusCode || 500;
            if ([301, 302, 303, 307, 308].includes(status) && upRes.headers.location) {
              try {
                const next = new URL(upRes.headers.location, urlObj);
                return fetchWithRedirects(next, depth + 1);
              } catch {
                return res.status(502).json({ success: false, message: "Bad redirect" });
              }
            }
            res.status(status);
            const ct = upRes.headers["content-type"] || "application/pdf";
            res.setHeader("Content-Type", ct);
            res.setHeader(
              "Content-Disposition",
              `inline; filename="${finalName}"; filename*=UTF-8''${encodeURIComponent(finalName)}`,
            );
            const clen = upRes.headers["content-length"];
            if (clen) res.setHeader("Content-Length", clen);
            upRes.pipe(res);
          },
        );
        upstream.on("error", () => {
          res.status(502).json({ success: false, message: "Proxy fetch failed" });
        });
      };

      fetchWithRedirects(parsed);
    } catch (e) {
      return res.status(500).json({ success: false, message: "Proxy error" });
    }
  });

  // Alternative stream route without ".pdf" in the URL to reduce IDM interception
  router.options("/dau/kmk/file/stream/:base", (req, res) => {
    const origin = req.headers.origin || "*";
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Vary", "Origin");
    res.header("Access-Control-Allow-Credentials", "true");
    res.header("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Authorization, Content-Type, Range");
    res.header(
      "Access-Control-Expose-Headers",
      "Accept-Ranges, Content-Encoding, Content-Length, Content-Range",
    );
    return res.sendStatus(204);
  });

  router.get("/dau/kmk/file/stream/:base", (req, res) => {
    try {
      const origin = req.headers.origin || "*";
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Vary", "Origin");
      res.header("Access-Control-Allow-Credentials", "true");
      res.header("Access-Control-Allow-Methods", "GET, OPTIONS");
      res.header("Access-Control-Allow-Headers", "Authorization, Content-Type, Range");
      res.header(
        "Access-Control-Expose-Headers",
        "Accept-Ranges, Content-Encoding, Content-Length, Content-Range",
      );

      // Allow embedding in iframe from local frontends (Next.js/Vite) to avoid "refused to connect"
      res.removeHeader("X-Frame-Options");
      res.setHeader("X-Frame-Options", "");
      res.setHeader(
        "Content-Security-Policy",
        [
          "default-src 'self'",
          // Allow the app on these origins to embed this response in an iframe
          "frame-ancestors 'self' http://localhost:3000 http://127.0.0.1:3000 http://localhost:5173 http://127.0.0.1:5173",
        ].join("; "),
      );

      const raw = req.params?.base || "";
      const safeBase = path.basename(raw);
      const name = `${safeBase}.pdf`;
      const fullPath = path.join(KMK_DIR, name);
      if (!fs.existsSync(fullPath)) {
        return res.status(404).json({ success: false, message: "File not found" });
      }
      const stat = fs.statSync(fullPath);
      const fileSize = stat.size;
      const range = req.headers.range;
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader(
        "Content-Disposition",
        `inline; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      );
      res.setHeader("Accept-Ranges", "bytes");
      const contentType = "application/pdf";
      if (range) {
        const match = /bytes=(\d*)-(\d*)/.exec(range);
        if (!match) return res.status(416).end();
        let start = match[1] ? parseInt(match[1], 10) : 0;
        let end = match[2] ? parseInt(match[2], 10) : fileSize - 1;
        if (isNaN(start) || isNaN(end) || start > end || end >= fileSize)
          return res.status(416).end();
        const chunkSize = end - start + 1;
        res.writeHead(206, {
          "Content-Range": `bytes ${start}-${end}/${fileSize}`,
          "Accept-Ranges": "bytes",
          "Content-Length": chunkSize,
          "Content-Type": contentType,
          "Content-Disposition": `inline; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        });
        fs.createReadStream(fullPath, { start, end }).pipe(res);
      } else {
        res.writeHead(200, {
          "Content-Length": fileSize,
          "Content-Type": contentType,
          "Content-Disposition": `inline; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        });
        fs.createReadStream(fullPath).pipe(res);
      }
    } catch (e) {
      return res.status(500).json({ success: false, message: "Failed to serve file" });
    }
  });
} catch {}

// Public proxy for external PDF URLs to bypass browser CORS when previewing
router.get("/dau/kmk/file/proxy", (req, res) => {
  try {
    const origin = req.headers.origin || "*";
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Vary", "Origin");
    res.header("Access-Control-Allow-Credentials", "true");
    res.header("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Authorization, Content-Type");

    // Allow embedding proxied PDFs in iframe from local frontends
    res.removeHeader("X-Frame-Options");
    res.setHeader("X-Frame-Options", "");
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "frame-ancestors 'self' http://localhost:3000 http://127.0.0.1:3000 http://localhost:5173 http://127.0.0.1:5173",
      ].join("; "),
    );

    const target = String(req.query.url || "");
    if (!target) return res.status(400).json({ success: false, message: "Missing url query" });
    let parsed;
    try {
      parsed = new URL(target);
    } catch {
      return res.status(400).json({ success: false, message: "Invalid url" });
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return res.status(400).json({ success: false, message: "Unsupported protocol" });
    }

    const insecure = String(req.query.insecure || "") === "1";
    const fetchWithRedirects = (urlObj, depth = 0) => {
      if (depth > 5) {
        return res.status(508).json({ success: false, message: "Too many redirects" });
      }
      const client = urlObj.protocol === "https:" ? https : http;
      const options = urlObj;
      const upstream = client.get(
        options,
        urlObj.protocol === "https:" && insecure ? { rejectUnauthorized: false } : undefined,
        (upRes) => {
          const status = upRes.statusCode || 500;
          if ([301, 302, 303, 307, 308].includes(status) && upRes.headers.location) {
            try {
              const next = new URL(upRes.headers.location, urlObj);
              return fetchWithRedirects(next, depth + 1);
            } catch {
              return res.status(502).json({ success: false, message: "Bad redirect" });
            }
          }
          res.status(status);
          const ct = upRes.headers["content-type"] || "application/pdf";
          res.setHeader("Content-Type", ct);
          // Derive a filename from the URL path for better UX in downloads/viewers
          const lastSegment = (
            urlObj.pathname.split("/").filter(Boolean).pop() || "file.pdf"
          ).replace(/"/g, "");
          res.setHeader(
            "Content-Disposition",
            `inline; filename="${lastSegment}"; filename*=UTF-8''${encodeURIComponent(lastSegment)}`,
          );
          const clen = upRes.headers["content-length"];
          if (clen) res.setHeader("Content-Length", clen);
          upRes.pipe(res);
        },
      );
      upstream.on("error", () => {
        res.status(502).json({ success: false, message: "Proxy fetch failed" });
      });
    };

    fetchWithRedirects(parsed);
  } catch (e) {
    return res.status(500).json({ success: false, message: "Proxy error" });
  }
});

// Public CORS-enabled file serving (no auth)
router.options("/dau/kmk/file/:filename", (req, res) => {
  const origin = req.headers.origin || "*";
  res.header("Access-Control-Allow-Origin", origin);
  res.header("Vary", "Origin");
  res.header("Access-Control-Allow-Credentials", "true");
  res.header("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Authorization, Content-Type, Range");
  res.header(
    "Access-Control-Expose-Headers",
    "Accept-Ranges, Content-Encoding, Content-Length, Content-Range",
  );
  return res.sendStatus(204);
});

router.get("/dau/kmk/file/:filename", (req, res) => {
  try {
    const origin = req.headers.origin || "*";
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Vary", "Origin");
    res.header("Access-Control-Allow-Credentials", "true");
    res.header("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Authorization, Content-Type, Range");
    res.header(
      "Access-Control-Expose-Headers",
      "Accept-Ranges, Content-Encoding, Content-Length, Content-Range",
    );

    // Allow embedding in iframe from local frontends
    res.removeHeader("X-Frame-Options");
    res.setHeader("X-Frame-Options", "");
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "frame-ancestors 'self' http://localhost:3000 http://127.0.0.1:3000 http://localhost:5173 http://127.0.0.1:5173",
      ].join("; "),
    );

    const raw = req.params?.filename || "";
    const safeName = path.basename(raw);
    const fullPath = path.join(KMK_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ success: false, message: "File not found" });
    }
    const stat = fs.statSync(fullPath);
    const fileSize = stat.size;
    const range = req.headers.range;
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
    );
    res.setHeader("Accept-Ranges", "bytes");
    const contentType = "application/pdf";

    if (range) {
      const match = /bytes=(\d*)-(\d*)/.exec(range);
      if (!match) {
        res.status(416).end();
        return;
      }
      let start = match[1] ? parseInt(match[1], 10) : 0;
      let end = match[2] ? parseInt(match[2], 10) : fileSize - 1;
      if (isNaN(start) || isNaN(end) || start > end || end >= fileSize) {
        res.status(416).end();
        return;
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${fileSize}`,
        "Accept-Ranges": "bytes",
        "Content-Length": chunkSize,
        "Content-Type": contentType,
        "Content-Disposition": `inline; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
      });
      const stream = fs.createReadStream(fullPath, { start, end });
      stream.pipe(res);
    } else {
      res.writeHead(200, {
        "Content-Length": fileSize,
        "Content-Type": contentType,
        "Content-Disposition": `inline; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
      });
      const stream = fs.createReadStream(fullPath);
      stream.pipe(res);
    }
  } catch (e) {
    return res.status(500).json({ success: false, message: "Failed to serve file" });
  }
});

// Protect remaining routes
router.use(authenticate);

// GET /api/v1/transfer-daerah/dau/transaksi
router.get("/dau/transaksi", getDauTransaksi);
// POST /api/v1/transfer-daerah/dau/transaksi
router.post("/dau/transaksi", createDauDetailTransaksi);

// GET /api/v1/transfer-daerah/dau/rekap/bulanan?kdpemda=...&bulan=...
router.get("/dau/rekap/bulanan", getDauRekapBulanan);

// GET /api/v1/transfer-daerah/dau/penundaan-cabut?kdpemda=...
router.get("/dau/penundaan-cabut", getDauPenundaanCabutByPemda);

// GET /api/v1/transfer-daerah/dau/rekap?kdpemda=...
router.get("/dau/rekap", getDauRekapByPemda);

// Reference dropdown endpoints for DAU Rekam Data Transaksi modal
// GET /api/v1/transfer-daerah/dau/ref/jenis
router.get("/dau/ref/jenis", getRefJenisOptions);
// GET /api/v1/transfer-daerah/dau/ref/kriteria?jenis=...
router.get("/dau/ref/kriteria", getRefKriteriaByJenis);
// GET /api/v1/transfer-daerah/dau/ref/dasar-pemotongan?kriteria=...
router.get("/dau/ref/dasar-pemotongan", getRefDasarPemotonganByKriteria);
// GET /api/v1/transfer-daerah/dau/ref/kode-akun?jenis=...&kriteria=...&no_kmk=...
router.get("/dau/ref/kode-akun", getRefKodeAkunOptions);

// GET /api/v1/transfer-daerah/dau/kmk
router.get("/dau/kmk", getKmkDauList);
// DELETE /api/v1/transfer-daerah/dau/kmk/:id -> deletes a row
router.delete("/dau/kmk/:id", deleteKmkDau);

// Setup multer storage for KMK uploads

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, KMK_DIR);
  },
  filename: (req, file, cb) => {
    // file-{thang}_{jenis}_{kriteria}_{random_6_digit_unique_id}
    const thang = (req.body?.thang ?? "").toString();
    const jenis = (req.body?.jenis ?? "").toString();
    const kriteria = (req.body?.kriteria ?? "").toString();
    const rand = Math.floor(100000 + Math.random() * 900000).toString();
    const ext = path.extname(file.originalname || "").toLowerCase() || ".pdf";
    const safe = `file_${thang}_${jenis}_${kriteria}_${rand}${ext}`.replace(
      /[^a-zA-Z0-9_.-]/g,
      "_",
    );
    cb(null, safe);
  },
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const ok = /pdf$/i.test(path.extname(file.originalname).replace(".", ""));
    if (!ok) return cb(new Error("Only PDF files are allowed"));
    cb(null, true);
  },
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB
});

// POST /api/v1/transfer-daerah/dau/kmk (multipart/form-data)
router.post("/dau/kmk", upload.single("file"), createKmkDau);

// GET /api/v1/transfer-daerah/dau/kmk/file/:filename -> serves the uploaded PDF
router.options("/dau/kmk/file/:filename", (req, res) => {
  const origin = req.headers.origin || "*";
  // When allowing credentials, reflect origin instead of '*'
  res.header("Access-Control-Allow-Origin", origin);
  res.header("Vary", "Origin");
  res.header("Access-Control-Allow-Credentials", "true");
  res.header("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Authorization, Content-Type");
  return res.sendStatus(204);
});

// (Removed duplicate inline-serving route)

// GET /api/v1/transfer-daerah/dau/kmk/penundaan
router.get("/dau/kmk/penundaan", getKmkPenundaanList);

// POST /api/v1/transfer-daerah/dau/kmk/penundaan
router.post("/dau/kmk/penundaan", createKmkCabut);

// GET /api/v1/transfer-daerah/dau/kmk/penundaan/dasar (distinct no_kmk options)
router.get("/dau/kmk/penundaan/dasar", getDasarPenundaanOptions);

// GET /api/v1/transfer-daerah/dau/kmk/pencabutan/dasar (list dasar pencabutan)
router.get("/dau/kmk/pencabutan/dasar", getDasarPencabutanOptions);

// GET /api/v1/transfer-daerah/dau/kmk/pencabutan?no_kmk=... (data pencabutan by no_kmk)
router.get("/dau/kmk/pencabutan", getKmkPencabutanByNoKmk);

// GET /api/v1/transfer-daerah/dau/kmk/penundaan/kppn?no_kmk=... (KPPN options by no_kmk)
router.get("/dau/kmk/penundaan/kppn", getKppnByNoKmk);

// GET /api/v1/transfer-daerah/dau/kmk/penundaan/kabkota?no_kmk=...&kppn=... (Kab/Kota by no_kmk and optional kppn)
router.get("/dau/kmk/penundaan/kabkota", getKabKotaByNoKmk);

// GET /api/v1/transfer-daerah/dau/kmk/potongan?no_kmk=...&thang=...
router.get("/dau/kmk/potongan", getKmkPotonganList);

// GET /api/v1/transfer-daerah/dau/kmk/pemotongan?no_kmk=...
router.get("/dau/kmk/pemotongan", getKmkPemotonganList);

export default router;
