import express from "express";
import { authenticate } from "../../../middleware/auth.js";
import {
  postInquiryQuery,
  previewConvertedQuery,
  getInquiryHealth,
} from "../controllers/inquiry-data.controller.js";
import {
  validateInquiryQuery,
  validatePreviewQuery,
  handleValidationErrors,
} from "../validators/inquiry-query.validator.js";

const router = express.Router();

// Protect all inquiry routes
router.use(authenticate);

// Health check
router.get("/query", getInquiryHealth);

// Execute query with pagination / download
router.post(
  "/query",
  validateInquiryQuery,
  handleValidationErrors,
  postInquiryQuery,
);

// Preview converted query
router.post(
  "/query/preview",
  validatePreviewQuery,
  handleValidationErrors,
  previewConvertedQuery,
);

export default router;
