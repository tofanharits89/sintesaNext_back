import { Router } from "express";
import {
  simpanHarmon,
  harmonisasi2,
  HarmonisasiQuery,
  simpanUpayaHarmonisasi,
  viewUpayaHarmonisasi,
} from "../controllers/harmonisasi.controller.js";
import { authenticate } from "../../../middleware/auth.js";

const router = Router();

// Apply authentication middleware to all routes
router.use(authenticate);

// Route untuk menyimpan data harmonisasi
router.post("/simpan", simpanHarmon);

// Route untuk menampilkan data harmonisasi
router.get("/view", harmonisasi2);

// Route untuk custom query harmonisasi
router.get("/query", HarmonisasiQuery);

// Route untuk menyimpan upaya harmonisasi
router.patch("/upaya", simpanUpayaHarmonisasi);

// Route untuk melihat upaya harmonisasi
router.get("/upaya/view", viewUpayaHarmonisasi);

export default router;
