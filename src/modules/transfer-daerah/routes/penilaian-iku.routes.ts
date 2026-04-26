import express from "express";
import { authenticate } from "../../../middleware/auth.js";
import {
  getReferensiIku,
  postSimpanMonevKanwil,
  postSimpanLkKppn,
} from "../controllers/penilaian-iku.controller.js";

const router = express.Router();

router.use(authenticate);

// GET  /transfer-daerah/iku/referensi/:encryptedQuery
// Used by MonevKanwil and LkKppn list tables
router.get("/referensi/:encryptedQuery", getReferensiIku);

// POST /transfer-daerah/iku/simpan-monev-kanwil
router.post("/simpan-monev-kanwil", postSimpanMonevKanwil);

// POST /transfer-daerah/iku/simpan-lk-kppn
router.post("/simpan-lk-kppn", postSimpanLkKppn);

export default router;
