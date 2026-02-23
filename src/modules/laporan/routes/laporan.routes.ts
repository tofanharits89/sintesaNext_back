import fs from "fs";
import path from "path";
import { Router } from "express";
import multer from "multer";
import { authenticate } from "../../../middleware/auth.js";
import {
  createWeeklyReport,
  getWeeklyReportFile,
  getWeeklyReports,
} from "../controllers/weekly-report.controller.js";

const uploadDir = path.resolve(process.cwd(), "uploads", "weekly-report");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const allowedExtensions = new Set([
  ".pdf",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const base = path
      .basename(file.originalname || "weekly-report", ext)
      .replace(/[^a-zA-Z0-9-_]/g, "_")
      .slice(0, 48);
    const stamp = Date.now();
    cb(null, `${base || "weekly-report"}-${stamp}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!allowedExtensions.has(ext)) {
      cb(new Error("Jenis file tidak didukung."));
      return;
    }
    cb(null, true);
  },
});

const router = Router();

router.use(authenticate);

router.get("/weekly-report", getWeeklyReports);
router.get("/monthly-report", getWeeklyReports);
router.post("/weekly-report", upload.single("file"), createWeeklyReport);
router.post("/monthly-report", upload.single("file"), createWeeklyReport);
router.get("/weekly-report/file/:id", getWeeklyReportFile);
router.get("/monthly-report/file/:id", getWeeklyReportFile);

export default router;
