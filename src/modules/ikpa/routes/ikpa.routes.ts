import { Router } from "express";
import {
  getAllIkpa,
  createIkpa,
  updateIkpa,
  deleteIkpa,
  getIkpaStats,
  uploadIkpaFile,
} from "../controller/ikpa.controller.js";

const router = Router();

router.get("/", getAllIkpa);
router.get("/stats", getIkpaStats);
router.post("/", uploadIkpaFile.single("file"), createIkpa);
router.put("/:id", uploadIkpaFile.single("file"), updateIkpa);
router.delete("/:id", deleteIkpa);

export default router;
