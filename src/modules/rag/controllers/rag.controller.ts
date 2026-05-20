import { Request, Response, NextFunction } from "express";
import { callRagService } from "../services/rag.service.js";

interface AuthenticatedRequest extends Request {
  user?: {
    id: string | number;
  };
}

/**
 * Controller for the RAG chat endpoint.
 *
 * Path: POST /api/v1/rag/chat
 */
export async function chatWithRag(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    const { message, sessionId } = (req.body || {}) as {
      message?: string;
      sessionId?: string;
    };

    if (!message || typeof message !== "string") {
      return res.status(400).json({
        success: false,
        message: "Field 'message' is required",
      });
    }

    const normalizedSessionId =
      typeof sessionId === "string" && sessionId.trim().length > 0
        ? sessionId
        : `session-${Date.now()}`;

    const userId =
      req.user?.id ??
      (req as any).userId ??
      null;

    const ragResponse = await callRagService({
      userId,
      sessionId: normalizedSessionId,
      message,
    });

    return res.json({
      success: true,
      answer: ragResponse.answer,
      sources: ragResponse.sources ?? [],
      traceId: ragResponse.traceId,
      nearingLimit: ragResponse.nearingLimit ?? false,
      approxPromptTokens: ragResponse.approxPromptTokens,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Streaming controller for the RAG chat endpoint.
 * 
 * Path: POST /api/v1/rag/chat/stream
 * 
 * Returns Server-Sent Events (SSE) for real-time streaming.
 */
export async function chatWithRagStream(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  const { callRagServiceStream } = await import("../services/rag.service.js");

  try {
    const { message, sessionId } = (req.body || {}) as {
      message?: string;
      sessionId?: string;
    };

    if (!message || typeof message !== "string") {
      return res.status(400).json({
        success: false,
        message: "Field 'message' is required",
      });
    }

    const normalizedSessionId =
      typeof sessionId === "string" && sessionId.trim().length > 0
        ? sessionId
        : `session-${Date.now()}`;

    const userId =
      req.user?.id ??
      (req as any).userId ??
      null;

    // Set SSE headers
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("X-No-Compression", "1");
    res.setHeader("Content-Encoding", "identity");
    res.flushHeaders();

    // Stream events from RAG service
    for await (const event of callRagServiceStream({
      userId,
      sessionId: normalizedSessionId,
      message,
    })) {
      const eventStr = `data: ${JSON.stringify(event)}\n\n`;

      res.write(eventStr);
      // Force flush for real-time streaming
      if (typeof (res as any).flush === "function") {
        (res as any).flush();
      }

      // Check if client disconnected
      if (res.writableEnded) {
        break;
      }
    }

    res.end();
  } catch (error) {
    // If headers haven't been sent, use next() for error handling
    if (!res.headersSent) {
      return next(error);
    }
    // Otherwise just end the stream
    res.write(`data: ${JSON.stringify({ type: "error", message: String(error) })}\n\n`);
    res.end();
  }
}
