import express from "express";
import { authenticate } from "../../../middleware/auth.js";
import {
  postInquiryQuery,
  previewConvertedQuery,
  getInquiryHealth,
} from "../controllers/inquiry-data.controller.js";

const router = express.Router();

// Protect all inquiry routes
router.use(authenticate);

// Health check
router.get("/query", getInquiryHealth);

// Execute query with pagination / download
router.post("/query", postInquiryQuery);

// Preview converted query
router.post("/query/preview", previewConvertedQuery);

export default router;
