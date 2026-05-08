import type { RequestHandler } from "express";
import express from "express";

import authRoutes from "../routes/authRoutes.js";
import authHealthRoutes from "../routes/auth-health.js";
import healthRoutes from "../routes/health.js";
import diagnosticsRoutes from "../routes/diagnostics.routes.js";
import userRoutes from "../routes/userRoutes.js";
import messagingRoutes from "../routes/messagingRoutes.js";
import analyticsRoutes from "../routes/analytics.js";
import notificationRoutes from "../routes/notificationRoutes.js";
import cacheRoutes from "../routes/cacheRoutes.js";
import cacheDebugRoutes from "../routes/cache-debug.routes.js";
import carisatkerRoutes from "../routes/carisatkerRoutes.js";
import inquiryDataRoutes from "../routes/inquiryDataRoutes.js";
import savedQueryRoutes from "../routes/savedQueryRoutes.js";
import trackNadineRoutes from "../routes/trackNadineRoutes.js";
import dashboardRoutes from "../routes/dashboardRoutes.js";
import supplierAnalyticsRoutes from "../routes/supplierAnalyticsRoutes.js";
import transferDaerahRoutes from "../routes/transferDaerahRoutes.js";
import whatsappRoutes from "../routes/whatsappRoutes.js";
import monitoringRoutes from "../routes/monitoringRoutes.js";
import settingsRoutes from "../routes/settingsRoutes.js";
import epaRekapRoutes from "../modules/epa/routes/epa-rekap.routes.js";
import ragRoutes from "../routes/ragRoutes.js";
import dispensasiRoutes from "../modules/dispensasi/index.js";
import ikpaRoutes from "../routes/ikpaRoutes.js";
import prognosisRoutes from "../modules/prognosis/index.js";
import harmonisasiRoutes from "../modules/harmonisasi/routes/harmonisasi.route.js";
import tpidRoutes from "../modules/tpid/route/tpid.route.js";
import blokirRoutes from "../modules/blokir/index.js";
import pnbpRoutes from "../modules/monev-pnbp/index.js";
import kkpRoutes from "../modules/monev-kkp/index.js";
import pengendalianBelanjaRoutes from "../modules/pengendalian-belanja/index.js";
import laporanRoutes from "../routes/laporanRoutes.js";
import ikuPaRoutes from "../routes/ikuPaRoutes.js";
import { mbgRoutes } from "../modules/mbg/index.js";
import { profileRoutes } from "../modules/profile/index.js";
import { kinerjaRoutes } from "../modules/kinerja/index.js";
import { weeklyRoutes } from "../modules/weekly/index.js";

// ... (existing code)

import { authenticate, requireAdmin } from "../middleware/auth.js";
import { authSecurityHeaders } from "../middleware/securityHeaders.js";

interface RegisterApiRoutesOptions {
  apiPrefix: string;
  authBases: string[];
  environment: string;
  authRateLimiters: {
    login: RequestHandler;
    register: RequestHandler;
  };
  generalApiRateLimit?: RequestHandler | null;
  redisCacheMiddleware?: RequestHandler | null;
  csrfProtection: RequestHandler;
}

export function registerApiRoutes(app: express.Express, options: RegisterApiRoutesOptions) {
  const {
    apiPrefix,
    authBases,
    environment,
    authRateLimiters,
    generalApiRateLimit,
    redisCacheMiddleware,
    csrfProtection,
  } = options;

  authBases.forEach((base) => {
    app.use(`${base}/auth/login`, authRateLimiters.login);
    app.use(`${base}/auth/register`, authRateLimiters.register);
  });

  // CSRF protection is now applied globally in app.ts
  // No need to apply it again here

  if (redisCacheMiddleware) {
    app.use(apiPrefix, redisCacheMiddleware);
  }

  if (generalApiRateLimit) {
    app.use(apiPrefix, generalApiRateLimit);
  }

  try {
    app.use(`${apiPrefix}/health`, healthRoutes);
    app.use(`${apiPrefix}/admin/diagnostics`, authenticate, requireAdmin, diagnosticsRoutes);

    authBases.forEach((base) => {
      app.use(`${base}/auth`, authSecurityHeaders, authHealthRoutes);
      app.use(`${base}/auth`, authSecurityHeaders, authRoutes);
    });

    app.use(`${apiPrefix}/users`, userRoutes);
    app.use(`${apiPrefix}/settings`, settingsRoutes);
    app.use(`${apiPrefix}/notifications`, notificationRoutes);
    app.use(`${apiPrefix}/messaging`, messagingRoutes);
    app.use(`${apiPrefix}/rag`, ragRoutes);
    app.use(`${apiPrefix}/analytics`, analyticsRoutes);
    app.use(`${apiPrefix}/supplier-analytics`, supplierAnalyticsRoutes);
    app.use(`${apiPrefix}/dashboard`, dashboardRoutes);
    app.use(`${apiPrefix}/transfer-daerah`, transferDaerahRoutes);
    app.use(`${apiPrefix}/laporan`, laporanRoutes);
    app.use(`${apiPrefix}/epa/rekap`, epaRekapRoutes);

    app.use(
      `${apiPrefix}/carisatker`,
      (req, res, next) => {
        if (environment === "test") {
          console.log(
            `[ROUTE DEBUG] Hitting ${apiPrefix}/carisatker route: ${req.method} ${req.originalUrl}`,
          );
        }
        next();
      },
      carisatkerRoutes,
    );

    app.use(`${apiPrefix}/inquiry-data`, inquiryDataRoutes);
    app.use(`${apiPrefix}/saved-queries`, savedQueryRoutes);
    app.use(`${apiPrefix}/track-nadine`, trackNadineRoutes);
    app.use(`${apiPrefix}/whatsapp`, whatsappRoutes);
    app.use(`${apiPrefix}/cache`, cacheRoutes);
    app.use(`${apiPrefix}/debug/cache`, cacheDebugRoutes);
    app.use(`${apiPrefix}/monitoring`, monitoringRoutes);
    app.use(`${apiPrefix}/dispensasi`, dispensasiRoutes);
    app.use(`${apiPrefix}/ikpa`, ikpaRoutes);
    app.use(`${apiPrefix}/prognosis`, prognosisRoutes);
    app.use(`${apiPrefix}/harmonisasi`, harmonisasiRoutes);
    app.use(`${apiPrefix}/tpid`, tpidRoutes);
    app.use(`${apiPrefix}/blokir`, blokirRoutes);
    app.use(`${apiPrefix}/monev-pnbp`, pnbpRoutes);
    app.use(`${apiPrefix}/monev-kkp`, kkpRoutes);
    app.use(`${apiPrefix}/pengendalian-belanja`, pengendalianBelanjaRoutes);
    app.use(`${apiPrefix}/iku-pa`, ikuPaRoutes);
    app.use(`${apiPrefix}/mbg`, mbgRoutes);
    app.use(`${apiPrefix}/profile`, profileRoutes);
    app.use(`${apiPrefix}/kinerja`, kinerjaRoutes);
    app.use(`${apiPrefix}/weekly`, weeklyRoutes);

    if (environment === "test") {
      app.use(`/cache`, cacheRoutes);
      app.use(`/debug/cache`, cacheDebugRoutes);
    }

    app.use(
      `${apiPrefix}/satker`,
      (req, res, next) => {
        if (environment === "test") {
          console.log(
            `[ROUTE DEBUG] Hitting ${apiPrefix}/satker alias route: ${req.method} ${req.originalUrl}`,
          );
        }
        next();
      },
      carisatkerRoutes,
    );
  } catch (e) {
    if (environment === "test") {
      console.error("[TestInit] Route mounting failed:", e);
    }
    throw e;
  }
}
