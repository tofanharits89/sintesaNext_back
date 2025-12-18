import express from "express";
import { authenticate } from "../../../middleware/auth.js";
import { generalRateLimit } from "../../../middleware/rateLimitMiddleware.js";
import { chatWithRag, chatWithRagStream } from "../controllers/rag.controller.js";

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

/**
 * @route POST /api/v1/rag/chat/stream
 * @desc Streaming chat with SSE - real-time agent responses
 * @access Private
 */
router.post(
  "/chat/stream",
  generalRateLimit("rag-chat-stream", 60, 60),
  chatWithRagStream,
);

export default router;

