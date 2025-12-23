import type { Request, Response, NextFunction } from "express";
import express from "express";
import cors, { type CorsOptions } from "cors";
import compression from "compression";
import cookieParser from "cookie-parser";
import morgan from "morgan";

import { baseHelmet } from "../config/security.js";
import logger from "../config/logger.js";
import { inputSanitizationMiddleware } from "../middleware/inputSanitizationMiddleware.js";
import { securityHeadersMiddleware } from "../middleware/securityHeaders.js";
import { checkIPBlock } from "../middleware/ipBlocker.js";
import { addRequestId } from "../middleware/errorHandler.js";

interface CoreMiddlewareOptions {
  corsOptions: CorsOptions;
  compressionOptions: Parameters<typeof compression>[0];
}

/**
 * Apply the core middleware stack (security, body parsing, instrumentation).
 * Extracted from app.ts to keep bootstrapping readable while preserving order.
 */
export function applyCoreMiddleware(app: express.Express, options: CoreMiddlewareOptions) {
  const { corsOptions, compressionOptions } = options;

  app.use(baseHelmet());
  app.use(cors(corsOptions));
  app.use(compression(compressionOptions));
  app.use(cookieParser());

  // Skip body parsers for multipart/form-data (let multer handle file uploads)
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.headers["content-type"]?.includes("multipart/form-data")) {
      return next();
    }
    express.json({ limit: "10mb" })(req, res, next);
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.headers["content-type"]?.includes("multipart/form-data")) {
      return next();
    }
    express.urlencoded({ extended: true, limit: "10mb" })(req, res, next);
  });

  app.use(inputSanitizationMiddleware());
  app.use(addRequestId);
  app.use(securityHeadersMiddleware);
  app.use(checkIPBlock);

  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = process.hrtime.bigint();
    res.on("finish", () => {
      const end = process.hrtime.bigint();
      const durationMs = Number(end - start) / 1_000_000;
      (res.locals as any).durationMs = durationMs;
    });
    next();
  });

  morgan.token("id", (req: any) => (req as any).id || "-");
  morgan.token("dur", (_req, res) => {
    const v = (res as any).locals?.durationMs;
    return typeof v === "number" ? v.toFixed(2) : "-";
  });
  const morganFormat =
    ':remote-addr - :remote-user [:date[clf]] ":method :url HTTP/:http-version" :status :res[content-length] ":referrer" ":user-agent" req_id=:id dur_ms=:dur';
  app.use(morgan(morganFormat, { stream: (logger as any).stream }));
}
