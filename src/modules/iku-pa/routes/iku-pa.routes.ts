import { Router } from "express";
import {
  getIkuKontrak,
  getIkuKontrakSummary,
  getIkuKontrakHeaderAverages,
  getIkuKontrakDetail,
} from "../controllers/iku-pa.controller.js";

const router = Router();

router.get("/kontrak/header-averages", getIkuKontrakHeaderAverages);
router.get("/kontrak/summary", getIkuKontrakSummary);
router.get("/kontrak/detail", getIkuKontrakDetail);
router.get("/kontrak", getIkuKontrak);

export default router;
