import express, { Router } from "express";
import { authenticate } from '../../../middleware/auth.js';
import { SimpanDispensasi } from '../controllers/dispensasi-controller.js';
import {
  tayangDispensasi,
  tayangKontrak,
  tayangTup,
  tayangMonitoring,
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
} from '../controllers/dispensasi-kppn.js';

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

// === DYNAMIC QUERY ROUTE (for base64-encoded SQL queries from frontend) ===
// Catch-all route: /dispensasi/:query where query is base64 encoded SQL
// Must be LAST after all other named routes
router.get("/:query", async (req, res, next) => {
  try {
    const query = req.params.query as string;
    console.log(`[Dispensasi Route] Received query param length: ${query?.length || 0}`);

    // Skip if it looks like it might be a typo or special route
    if (!query || query.length < 50) {
      console.log(`[Dispensasi Route] Query too short, passing to next handler`);
      return next();
    }

    // Try to decode as base64
    let decodedQuery: string;
    try {
      decodedQuery = Buffer.from(query, "base64").toString("utf8");
    } catch (e) {
      // Not valid base64, pass to next handler
      console.log(`[Dispensasi Route] Invalid base64, passing to next handler`);
      return next();
    }

    // Verify it looks like a SQL query
    if (!decodedQuery.toUpperCase().includes("SELECT")) {
      console.log(`[Dispensasi Route] Not a SELECT query, passing to next handler`);
      return next();
    }

    // Get query parameters
    const limit = parseInt((req.query.limit as string) || "15", 10);
    const page = parseInt((req.query.page as string) || "0", 10);

    console.log(
      `[Dispensasi Query] Executing: ${decodedQuery.substring(0, 80)}... (page: ${page}, limit: ${limit})`,
    );

    // Express req.query may be immutable, so use custom property
    (req as any).decodedQuery = decodedQuery;
    (req as any).queryLimit = limit;
    (req as any).queryPage = page;

    // Call tayangDispensasi with modified request
    try {
      return await tayangDispensasi(req, res);
    } catch (controllerError) {
      // Let error handler middleware handle it
      return next(controllerError);
    }
  } catch (error) {
    console.error("[Dispensasi Dynamic Query] Error:", error);
    // Pass to error handler instead of manual response
    return next(error);
  }
});

export default router;
