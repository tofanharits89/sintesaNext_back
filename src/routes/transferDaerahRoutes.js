import express from "express";
import { authenticate } from "../middleware/auth.js";
import { getKmkDauList } from "../controllers/transferDaerahController.js";

const router = express.Router();

// Protect all routes
router.use(authenticate);

// GET /api/v1/transfer-daerah/dau/kmk
router.get("/dau/kmk", getKmkDauList);

export default router;
