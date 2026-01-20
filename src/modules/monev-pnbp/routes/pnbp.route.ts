import { Router } from "express";
import {
  tayangMonevPnbp,
  updateMonevPnbp,
  updateLapPnbp,
  getLaporan,
  getRekamanNotaDinas,
  getRekaman,
} from "../controller/pnbp.controller.js";
import { authenticate } from "../../../middleware/auth.js"; // Assuming standard auth middleware exists and is needed

const router = Router();

// Apply authentication to all routes if required, or specific ones.
// Based on context, most routes likely require auth.
router.use(authenticate);

router.get("/tayang", tayangMonevPnbp);
router.patch("/update", updateMonevPnbp);
router.patch("/update-laporan", updateLapPnbp);
router.get("/laporan", getLaporan);
router.get("/rekaman-nd", getRekamanNotaDinas);
router.get("/rekaman", getRekaman);

export default router;
