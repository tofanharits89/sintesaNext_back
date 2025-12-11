import type { Request, Response } from "express";
import express from "express";

import { staticCache, noCache } from "../middleware/cacheMiddleware.js";
import { cache } from "../services/infrastructure/cache/cache.js";
import logger from "../config/logger.js";

interface HealthEndpointOptions {
  apiPrefix: string;
  environment: string;
  shouldUseCsrf: boolean;
}

/**
 * Register health, readiness, and diagnostic-friendly root endpoints.
 */
export function registerHealthEndpoints(app: express.Express, options: HealthEndpointOptions) {
  const { apiPrefix, environment, shouldUseCsrf } = options;

  const healthHandler = (_req: Request, res: Response) => {
    res.status(200).json({
      status: "healthy",
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      environment,
    });
  };

  app.get("/health", healthHandler);
  app.get("/api/health", healthHandler);

  app.get("/healthz", (_req: Request, res: Response) => {
    res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
  });

  app.get("/readyz", async (_req: Request, res: Response) => {
    const checks: Record<string, any> = { ts: new Date().toISOString() };
    let dbOk = false;
    let redisOk = false;
    try {
      const mod = await import("../config/sequelize.js");
      const { testConnection } = mod as any;
      dbOk = typeof testConnection === "function" ? await testConnection() : false;
    } catch (e: any) {
      checks.dbError = e?.message || String(e);
    }
    try {
      await cache.get("health-check-test");
      redisOk = true;
    } catch (e: any) {
      checks.redisError = e?.message || String(e);
    }
    const ready = dbOk && redisOk;
    res
      .status(ready ? 200 : 503)
      .json({ status: ready ? "ready" : "not_ready", db: dbOk, redis: redisOk, ...checks });
  });

  app.get("/", staticCache(), (_req: Request, res: Response) => {
    res.json({
      name: "Sintesa Backend API",
      version: "1.0.0",
      status: "running",
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/test-simple", (_req: Request, res: Response) => {
    res.json({ message: "Simple test", timestamp: new Date().toISOString() });
  });

  app.get("/test-compression", staticCache(), (_req: Request, res: Response) => {
    const largeData = {
      message: "This is a test endpoint for compression and caching",
      data: Array.from({ length: 100 }, (_, i) => ({
        id: i + 1,
        name: `Item ${i + 1}`,
        description: `This is a detailed description for item ${i + 1} with lots of text to make the response larger and trigger compression. Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.`,
        timestamp: new Date().toISOString(),
        metadata: {
          category: `Category ${(i % 5) + 1}`,
          tags: [`tag${i}`, `tag${i + 1}`, `tag${i + 2}`],
          properties: {
            color: `#${Math.floor(Math.random() * 16777215).toString(16)}`,
            size: Math.floor(Math.random() * 100) + 1,
            weight: Math.floor(Math.random() * 1000) + 1,
          },
        },
      })),
      timestamp: new Date().toISOString(),
      totalItems: 100,
    };
    res.json(largeData);
  });

  app.get(`${apiPrefix}/csrf-token`, noCache, async (req: Request, res: Response) => {
    try {
      if (shouldUseCsrf) {
        const { generateCSRFResponse } = await import("../utils/csrfSimple.js");
        const response = await generateCSRFResponse(req, res);
        res.status(200).json(response);
      } else {
        const token = "test-csrf-token";
        res.status(200).json({ success: true, token, expiresIn: 28800 });
      }
    } catch (e) {
      (logger as any).error("[CSRF] Token generation failed:", e);
      res.status(500).json({ success: false, message: "Failed to generate CSRF token" });
    }
  });
}
