import express from "express";
import { authenticate } from "../../../middleware/auth.js";
import { generalRateLimit } from "../../../middleware/rateLimitMiddleware.js";
import { chatWithRag } from "../controllers/rag.controller.js";

const router = express.Router();

// Require authentication for all RAG endpoints
router.use(authenticate);

/**
 * @route POST /api/v1/rag/chat
 * @desc Proxy chat request to Python RAG microservice
 * @access Private
 */
router.post(
  "/chat",
  generalRateLimit("rag-chat", 60, 60),
  chatWithRag,
);

export default router;

