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
  const apiKey = process.env.RAG_SERVICE_API_KEY;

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
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (apiKey) {
      headers["X-API-Key"] = apiKey;
    }

    const res = await fetch(url as any, {
      method: "POST",
      headers: headers as any,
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

/**
 * SSE Event types from the streaming agent endpoint
 */
export interface StreamEvent {
  type: 'step_start' | 'tool_call' | 'tool_result' | 'sources' | 'content' | 'done' | 'error' | 'agent_selected';
  step?: number;
  action?: string;
  tool?: string;
  query?: string;
  success?: boolean;
  documents_found?: number;
  sources?: RagChatSource[];
  content?: string;
  full_content?: string;
  total_steps?: number;
  tool_calls_count?: number;
  trace_id?: string;
  error_type?: string;
  message?: string;
  recoverable?: boolean;
  agent_name?: string;
}

/**
 * Call the streaming agent endpoint and yield SSE events.
 * 
 * This uses the new `/v1/agent/chat/stream` endpoint for real-time feedback.
 */
export async function* callRagServiceStream(
  payload: RagChatRequest
): AsyncGenerator<StreamEvent, void, unknown> {
  const baseUrl = (process.env.RAG_SERVICE_URL || "http://localhost:8005").replace(/\/$/, "");
  const url = `${baseUrl}/v1/agent/chat/stream`;
  const apiKey = process.env.RAG_SERVICE_API_KEY;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  logger.info(`[RAG] streaming call start: ${url} | session: ${payload.sessionId} | msgLen: ${payload.message?.length ?? 0}`);

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Accept": "text/event-stream",
    };
    if (apiKey) {
      headers["X-API-Key"] = apiKey;
    }

    const res = await fetch(url as any, {
      method: "POST",
      headers: headers as any,
      body: JSON.stringify({
        user_id: payload.userId,
        session_id: payload.sessionId,
        message: payload.message,
      }),
      signal: controller.signal as any,
    } as any);

    if (!res.ok) {
      const text = await (res as any).text();
      logger.error("RAG streaming service returned non-OK status", {
        status: res.status,
        body: text,
      });
      throw new Error(`RAG service error (${res.status})`);
    }

    // Read the SSE stream using Node.js stream API
    const body = res.body as NodeJS.ReadableStream;
    let buffer = "";

    // Create a promise-based iterator for the Node.js stream
    const chunks: StreamEvent[] = [];
    let resolveNext: ((value: IteratorResult<StreamEvent>) => void) | null = null;
    let done = false;
    let error: Error | null = null;

    const processBuffer = () => {
      // Process complete SSE events (separated by double newlines)
      const lines = buffer.split("\n\n");
      buffer = lines.pop() || ""; // Keep incomplete line in buffer

      for (const line of lines) {
        if (line.startsWith("data: ")) {
          const dataStr = line.slice(6).trim();
          if (dataStr && dataStr !== "[DONE]") {
            try {
              const event: StreamEvent = JSON.parse(dataStr);
              if (resolveNext) {
                const resolve = resolveNext;
                resolveNext = null;
                resolve({ value: event, done: false });
              } else {
                chunks.push(event);
              }
            } catch (e) {
              logger.warn("Failed to parse SSE event", { data: dataStr });
            }
          }
        }
      }
    };

    body.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");

      processBuffer();
    });

    body.on("end", () => {
      // Process any remaining data in buffer
      if (buffer.startsWith("data: ")) {
        const dataStr = buffer.slice(6).trim();
        if (dataStr && dataStr !== "[DONE]") {
          try {
            const event: StreamEvent = JSON.parse(dataStr);
            chunks.push(event);
          } catch (e) {
            // Ignore
          }
        }
      }
      done = true;
      if (resolveNext) {
        const resolve = resolveNext;
        resolveNext = null;
        if (chunks.length > 0) {
          resolve({ value: chunks.shift()!, done: false });
        } else {
          resolve({ value: undefined as any, done: true });
        }
      }
    });

    body.on("error", (err: Error) => {
      error = err;
      if (resolveNext) {
        const resolve = resolveNext;
        resolveNext = null;
        resolve({ value: undefined as any, done: true });
      }
    });

    // Yield events as they come
    while (true) {
      if (chunks.length > 0) {
        yield chunks.shift()!;
      } else if (done) {
        break;
      } else if (error) {
        throw error;
      } else {
        // Wait for next chunk
        const result = await new Promise<IteratorResult<StreamEvent>>((resolve) => {
          resolveNext = resolve;
        });
        if (result.done) break;
        yield result.value;
      }
    }

    logger.info("[RAG] streaming call complete");

  } catch (error: any) {
    console.error("[RAG] streaming call error", {
      error: error?.message || String(error),
      timeoutMs: DEFAULT_TIMEOUT_MS,
    });

    if (error?.name === "AbortError") {
      logger.warn("RAG streaming service request timed out", {
        timeoutMs: DEFAULT_TIMEOUT_MS,
      });
      yield {
        type: "error",
        error_type: "timeout",
        message: "RAG service timeout",
        recoverable: true,
      };
      return;
    }

    logger.error("RAG streaming service request failed", {
      error: error?.message || String(error),
    });

    yield {
      type: "error",
      error_type: "connection_error",
      message: error?.message || "RAG service connection failed",
      recoverable: true,
    };
  } finally {
    clearTimeout(timeout);
  }
}

