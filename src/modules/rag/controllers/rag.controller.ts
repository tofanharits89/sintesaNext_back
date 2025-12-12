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
