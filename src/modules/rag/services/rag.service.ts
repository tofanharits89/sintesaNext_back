import fetch from "node-fetch";
import logger from "../../../config/logger.js";

export interface RagChatRequest {
  userId: string | number | null;
  sessionId: string;
  message: string;
}

export interface RagChatSource {
  id?: string;
  title?: string;
  url?: string;
  score?: number;
}

export interface RagChatResponse {
  answer: string;
  sources?: RagChatSource[];
  traceId?: string;
  nearingLimit?: boolean;
  approxPromptTokens?: number;
}

// Allow more time for local LM Studio + RAG service to respond.
// Local models may need >15s for first request or long answers.
// Default aligns with the Python service timeout (180s) unless overridden via env.
const DEFAULT_TIMEOUT_MS = Number(process.env.RAG_SERVICE_TIMEOUT_MS || 180_000);

/**
 * Call the external Python RAG microservice.
 *
 * This is a thin wrapper so the rest of the backend does not need
 * to know about URLs or timeouts. The real implementation can be
 * adjusted once the Python service is available.
 */
export async function callRagService(payload: RagChatRequest): Promise<RagChatResponse> {
  const baseUrl = (process.env.RAG_SERVICE_URL || "http://localhost:8005").replace(/\/$/, "");
  const url = `${baseUrl}/v1/agent/chat`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  // Debug: log outgoing request start + timeout budget
  console.log("[RAG] call start", {
    url,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    sessionId: payload.sessionId,
    messageLength: payload.message?.length ?? 0,
  });

  try {
    const res = await fetch(url as any, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      } as any,
      body: JSON.stringify({
        user_id: payload.userId,
        session_id: payload.sessionId,
        message: payload.message,
      }),
      // node-fetch v3 uses the standard AbortController
      signal: controller.signal as any,
    } as any);

    const text = await (res as any).text();
    let json: any = {};

    if (text) {
      try {
        json = JSON.parse(text);
      } catch (e) {
        logger.error("RAG service returned non-JSON response", {
          text: text.slice(0, 500),
        });
        throw new Error("Invalid response from RAG service");
      }
    }

    if (!res.ok) {
      logger.error("RAG service returned non-OK status", {
        status: res.status,
        body: json,
      });
      throw new Error(json?.message || `RAG service error (${res.status})`);
    }

    const response: RagChatResponse = {
      answer: json.answer || "",
      sources: Array.isArray(json.sources) ? json.sources : [],
      traceId: json.trace_id || json.traceId,
      nearingLimit:
        typeof json.nearing_limit === "boolean"
          ? json.nearing_limit
          : json.nearingLimit,
      approxPromptTokens:
        typeof json.approx_prompt_tokens === "number"
          ? json.approx_prompt_tokens
          : json.approxPromptTokens,
    };

    console.log("[RAG] call success", {
      status: res.status,
      traceId: response.traceId,
      answerPreview: response.answer.slice(0, 80),
    });

    return response;
  } catch (error: any) {
    console.error("[RAG] call error", {
      error: error?.message || String(error),
      timeoutMs: DEFAULT_TIMEOUT_MS,
    });
    if (error?.name === "AbortError") {
      logger.warn("RAG service request timed out", {
        timeoutMs: DEFAULT_TIMEOUT_MS,
      });
      throw new Error("RAG service timeout");
    }

    logger.error("RAG service request failed", {
      error: error?.message || String(error),
    });
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
