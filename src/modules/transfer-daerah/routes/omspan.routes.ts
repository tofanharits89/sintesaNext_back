import express from "express";
import { authenticate } from "../../../middleware/auth.js";
import {
  simpanPemotonganOmspan,
  simpanPenundaanOmspan,
  truncateDataOmspan,
  getUpdateInfoOmspan,
  getRekonOmspanLive,
  getRekonPotonganOmspan,
  getRekapRekonOmspan,
} from "../controllers/omspan.controller.js";

const router = express.Router();

router.use(authenticate);

// POST  /transfer-daerah/omspan/pemotongan  — batch simpan data pemotongan dari OMSPAN
router.post("/pemotongan", simpanPemotonganOmspan);

// POST  /transfer-daerah/omspan/penundaan   — batch simpan data penundaan dari OMSPAN
router.post("/penundaan", simpanPenundaanOmspan);

// DELETE /transfer-daerah/omspan/truncate   — hapus/reset data sebelum sinkronisasi ulang
router.delete("/truncate", truncateDataOmspan);

// GET  /transfer-daerah/omspan/update-info  — tanggal update terakhir data pemotongan
router.get("/update-info", getUpdateInfoOmspan);

// GET  /transfer-daerah/omspan/rekon-live   — detail rekon sintesa vs OMSPAN (modal)
//   Query: thang, kdpemda, kdkppn, bulan
router.get("/rekon-live", getRekonOmspanLive);

// GET  /transfer-daerah/omspan/rekon-potongan — detail per akun potongan (modal sub-table)
//   Query: thang, kdpemda, kdkppn, bulan
router.get("/rekon-potongan", getRekonPotonganOmspan);

// GET  /transfer-daerah/omspan/rekap          — daftar rekap rekon (tabel utama)
//   Query: thang, kdpemda, kdkppn, bulan, bedadata
router.get("/rekap", getRekapRekonOmspan);

export default router;
