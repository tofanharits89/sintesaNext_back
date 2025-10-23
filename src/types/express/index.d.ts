import type { Server as IOServer } from "socket.io";

declare global {
  namespace Express {
    interface Request {
      // Populated by auth middleware; refine later
      user?: any;
      tokenHash?: string;
      // MetricsCollector middleware fields
      startTime?: number;
      originalSize?: number;
      compressedSize?: number;
      compressionAlgorithm?: "gzip" | "brotli" | "none";
      // Saved-query middleware field
      savedQuery?: unknown;
      // Validation helpers
      validatedBody?: Record<string, unknown>;
      validatedQuery?: Record<string, unknown>;
    }

    interface Application {
      // Allow app.get("io") to return the Socket.IO server instance
      get(name: "io"): IOServer;
    }
  }
}

export {};

