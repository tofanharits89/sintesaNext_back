import express from "express";
import { authenticate } from "../../../middleware/auth.js";
import { dailyPrivateAlignedCache } from "../../../middleware/cacheMiddleware.js";
import {
  getDipa,
  getJenbel,
  getProgram,
  getPerbandingan,
  getRpd,
  getSatker,
  getTren,
  getBkpk,
  getDukman,
  getTrenJenbel,
  getIkpa,
} from "../controller/profile.controller.js";

const router = express.Router();

// All endpoints: authenticated + daily cache
// Query params: ?thang=2026&dept=004&unit=00&prov=00

router.get("/dipa", authenticate, dailyPrivateAlignedCache(), getDipa);
router.get("/jenbel", authenticate, dailyPrivateAlignedCache(), getJenbel);
router.get("/program", authenticate, dailyPrivateAlignedCache(), getProgram);
router.get("/perbandingan", authenticate, dailyPrivateAlignedCache(), getPerbandingan);
router.get("/rpd", authenticate, dailyPrivateAlignedCache(), getRpd);
router.get("/satker", authenticate, dailyPrivateAlignedCache(), getSatker);
router.get("/tren", authenticate, dailyPrivateAlignedCache(), getTren);
router.get("/bkpk", authenticate, dailyPrivateAlignedCache(), getBkpk);
router.get("/dukman", authenticate, dailyPrivateAlignedCache(), getDukman);
router.get("/trenjenbel", authenticate, dailyPrivateAlignedCache(), getTrenJenbel);
router.get("/ikpa", authenticate, dailyPrivateAlignedCache(), getIkpa);

export default router;
