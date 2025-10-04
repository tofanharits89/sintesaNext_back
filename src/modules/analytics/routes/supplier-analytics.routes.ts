import express from "express";
import { authenticate } from '../../../middleware/auth.js';
import { dailyPrivateAlignedCache } from '../../../middleware/cacheMiddleware.js';
import {
  getColumns,
  getHealth,
  getDashboard,
  getProfile,
  getConcentration,
  getAnomalies,
  getClusters,
  getNetwork,
} from '../controllers/supplier-analytics.controller.js';

const router = express.Router();

// Meta
router.get("/meta/columns", authenticate, dailyPrivateAlignedCache(), getColumns);
router.get("/health", authenticate, getHealth);

// 1. Dashboard Supplier
router.get("/dashboard", authenticate, dailyPrivateAlignedCache(), getDashboard);

// 2. Profil Supplier
router.get("/profile", authenticate, dailyPrivateAlignedCache(), getProfile);

// 3. Konsentrasi Supplier
router.get("/concentration", authenticate, dailyPrivateAlignedCache(), getConcentration);

// 4. Deteksi Anomali Supplier
router.get("/anomalies", authenticate, dailyPrivateAlignedCache(), getAnomalies);

// 5. Klaster Supplier
router.get("/clusters", authenticate, dailyPrivateAlignedCache(), getClusters);

// 6. Jaringan Supplier
router.get("/network", authenticate, dailyPrivateAlignedCache(), getNetwork);

export default router;
