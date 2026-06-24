import { Router } from "express";
import {
  getIkuKontrak,
  getIkuKontrakSummary,
  getIkuKontrakHeaderAverages,
  getIkuKontrakDetail,
  getApbdMapData,
  getApbdDetailByKanwil,
  getApbdNasional,
} from "../controllers/iku-pa.controller.js";


const router = Router();

router.get("/kontrak/header-averages", getIkuKontrakHeaderAverages);
router.get("/kontrak/summary", getIkuKontrakSummary);
router.get("/kontrak/detail", getIkuKontrakDetail);
router.get("/kontrak", getIkuKontrak);
router.get("/apbd/map", getApbdMapData);
router.get("/apbd/nasional", getApbdNasional);
router.get("/apbd/detail", getApbdDetailByKanwil);


export default router;
