import { Router } from "express";
import {
  simpanHarmon,
  harmonisasi2,
  HarmonisasiQuery,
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

export default router;
