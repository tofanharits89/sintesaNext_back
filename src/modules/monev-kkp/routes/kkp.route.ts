import { Router } from "express";
import { getKkpKppn, getKkpMonitoringKppn } from "../controller/kkp.controller.js";
import { authenticate } from "../../../middleware/auth.js";

const router = Router();

router.get("/kppn", authenticate, getKkpKppn);
router.get("/kanwil/monitoring-kppn", authenticate, getKkpMonitoringKppn);

export default router;
