import type { Request, Response } from "express";
import logger from "../../../config/logger.js";
import sequelize from "../../../config/sequelize.js";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import { QueryTypes } from "sequelize";
import { cache } from "../../../services/infrastructure/cache/cache.js";
import {
  withCache,
  secondsUntilNextJakartaRollover,
  generateCacheKey,
} from "../../../utils/cacheHelpers.js";
import { sendSuccess, sendServerError } from "../../../utils/responseHelpers.js";
import { fetchProgramData } from "../services/programData.service.js";
import { fetchQuickStats } from "../services/quickStats.service.js";
import {
  fetchRealisasiPerJenisBelanja as fetchJenisBelanja,
  fetchTrenRealisasiBulananPerJenisBelanja as fetchTrenJenisBelanja,
} from "../services/jenisBelanja.service.js";
import {
  fetchRealisasiKLPaguTerbesar as fetchKLPaguTerbesar,
  fetchRealisasiKLPaguProgramTerbesar as fetchKLPaguProgramTerbesar,
  fetchPersentaseRealisasiKL as fetchPersenKL,
} from "../services/kl.service.js";
import { fetchMbgQuickStats } from "../services/mbgQuickStats.service.js";
import {
  fetchMbgMapStats,
  fetchMbgMapChoropleth,
  fetchPenerimaByRegency,
} from "../services/mbgMapStats.service.js";
import {
  fetchMbgPenerimaRankings,
  fetchProvRankings,
} from "../services/mbgPenerimaRankings.service.js";
import { fetchRealisasiBgn } from "../services/mbgRealisasiBgn.service.js";
import { fetchSebaranPenerima } from "../services/mbgSebaranPenerima.service.js";
import { fetchEfektivitasProgram } from "../services/mbgEfektivitasProgram.service.js";
import {
  fetchLokusProvinsi,
  fetchLokusData,
  fetchLokusExportAll,
} from "../services/mbgLokusRekap.service.js";
import {
  fetchNtpKategori,
  fetchNtpProvinsi,
  fetchNtpData,
  fetchNtpExport,
} from "../services/ntpNtn.service.js";
import {
  fetchPdrbKategori,
  fetchPdrbProvinsi,
  fetchPdrbData,
  fetchPdrbExport,
} from "../services/pdrbLu.service.js";
import {
  fetchKomoditasKategori,
  fetchKomoditasProvinsi,
  fetchKomoditasData,
  fetchKomoditasExport,
} from "../services/komoditas.service.js";
import { fetchPetugasProvinsi, fetchPetugasData } from "../services/petugas.service.js";
import { fetchSppgKanwil, fetchSppgData } from "../services/sppg.service.js";
import { fetchUnduhData } from "../services/unduhData.service.js";

/**
 * Get dashboard quick statistics
 * Returns APBN-related metrics: Jumlah DIPA, Pagu APBN, Pagu DIPA, Realisasi, Blokir, Sisa Pagu DIPA
 * Behavior preserved from legacy JS implementation.
 */
export const getQuickStats = async (req: Request, res: Response) => {
  try {
    const { kanwil, year } = (req as any).query as { kanwil?: string; year?: string };
    const selectedYear = year || "2026";

    logger.info(
      `Fetching quick stats with kanwil: ${kanwil}, year: ${selectedYear} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    // Generate cache key based on kanwil and year filter
    const cacheKey = generateCacheKey("quickStats", { kanwil, year: selectedYear });

    // Check cache first
    const cachedResult = await cache.get(cacheKey);
    if (cachedResult) {
      logger.info(`Cache HIT for quick-stats: ${cacheKey}`);
      // Handle new format with _meta wrapper
      if (cachedResult._meta && cachedResult.data) {
        return sendSuccess(res, cachedResult.data, "Success (cached)", 200, {
          cached: true,
          _meta: cachedResult._meta,
        });
      }
      return sendSuccess(res, cachedResult, "Success (cached)", 200, { cached: true });
    }

    logger.info(`Cache MISS for quick-stats: ${cacheKey}`);
    const result = await fetchQuickStats(kanwil, selectedYear);

    const ttlSeconds = 12 * 60 * 60;
    const nowUtcMs = Date.now();
    const expiresUtcIso = new Date(nowUtcMs + ttlSeconds * 1000).toISOString();
    const jakartaIso = new Date(nowUtcMs).toISOString();

    const meta = {
      asOfJakarta: jakartaIso,
      cacheExpiresAtUtc: expiresUtcIso,
      cacheMaxAgeSeconds: ttlSeconds,
    };

    // Cache the result wrapped with metadata
    await cache.set(cacheKey, { data: result, _meta: meta }, { ttl: ttlSeconds });

    // Set meta headers for Next proxy compatibility
    try {
      (res as any).setHeader?.("x-as-of-jakarta", jakartaIso);
      (res as any).setHeader?.("x-cache-expires-at-utc", expiresUtcIso);
      (res as any).setHeader?.("x-cache-maxage", String(ttlSeconds));
    } catch {}

    return sendSuccess(res, result, "Success", 200, { _meta: meta });
  } catch (error: any) {
    logger.error(`Error fetching dashboard quick stats: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);
    // Do not return mock data; surface server error instead
    return sendServerError(res, "Database error");
  }
};

/**
 * Get MBG dashboard quick statistics
 * Returns 6 summary metrics sourced from data_bgn_2025 schema in monev database.
 */
export const getMbgQuickStats = async (req: Request, res: Response) => {
  try {
    const { year } = (req as any).query as { year?: string };
    const selectedYear = year || "2026";

    logger.info(
      `Fetching MBG quick stats for year: ${selectedYear}, user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    const result = await fetchMbgQuickStats(selectedYear);

    const ttlSeconds = 12 * 60 * 60; // 12 hours
    const nowUtcMs = Date.now();
    const expiresUtcIso = new Date(nowUtcMs + ttlSeconds * 1000).toISOString();
    const jakartaIso = new Date(nowUtcMs).toISOString();

    const meta = {
      asOfJakarta: jakartaIso,
      cacheExpiresAtUtc: expiresUtcIso,
      cacheMaxAgeSeconds: ttlSeconds,
    };

    return sendSuccess(res, result, "Success", 200, { _meta: meta });
  } catch (error: any) {
    logger.error(`Error fetching MBG quick stats: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);
    return sendServerError(res, "Database error");
  }
};

/**
 * Get MBG map statistics for national/province/regency overlay.
 * Source: data_bgn_2025 raw tables.
 */
export const getMbgMapStats = async (req: Request, res: Response) => {
  try {
    const { scope, provinceName, year } = (req as any).query as {
      scope?: "national" | "province" | "regency";
      provinceName?: string;
      year?: string;
    };
    const selectedYear = year || "2026";

    const selectedScope =
      scope === "province" || scope === "regency" || scope === "national" ? scope : "national";

    logger.info(
      `Fetching MBG map stats scope=${selectedScope}, year=${selectedYear}, provinceName=${provinceName || "-"} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    const stats = await fetchMbgMapStats(selectedScope, provinceName, selectedYear);
    return sendSuccess(
      res,
      {
        scope: selectedScope,
        provinceName: provinceName || null,
        stats,
      },
      "Success",
      200,
    );
  } catch (error: any) {
    logger.error(`Error fetching MBG map stats: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);
    return sendServerError(res, "Database error");
  }
};

/**
 * Get per-province indicator values for choropleth map coloring.
 * Source: data_bgn_2025 raw tables.
 */
export const getMbgMapChoropleth = async (req: Request, res: Response) => {
  try {
    const { year } = (req as any).query as { year?: string };
    const selectedYear = year || "2026";
    logger.info(
      `Fetching MBG map choropleth year=${selectedYear} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );
    const data = await fetchMbgMapChoropleth(selectedYear);
    return sendSuccess(res, data, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching MBG map choropleth: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

/**
 * Get penerima per kabupaten/kota for a given province.
 */
export const getPenerimaByRegency = async (req: Request, res: Response) => {
  try {
    const { prov, year } = req.query as { prov?: string; year?: string };
    const selectedYear = year || "2026";
    if (!prov || typeof prov !== "string" || !prov.trim()) {
      return res.status(400).json({ success: false, message: "Parameter prov wajib diisi" });
    }
    logger.info(
      `Fetching penerima by regency for prov: ${prov}, year: ${selectedYear}, user ${(req as any).user.id}`,
    );
    const data = await fetchPenerimaByRegency(prov.trim(), selectedYear);
    return sendSuccess(res, data, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching penerima by regency: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

/**
 * Get per-province rankings for penerima, sppg, petugas.
 */
export const getMbgProvRankings = async (req: Request, res: Response) => {
  try {
    const { year } = (req as any).query as { year?: string };
    const selectedYear = year || "2026";
    logger.info(
      `Fetching MBG province rankings year=${selectedYear} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );
    const data = await fetchProvRankings(selectedYear);
    return sendSuccess(res, data, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching MBG province rankings: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

/**
 * Get BGN program effectiveness metrics comparing 2025 vs 2026.
 */
export const getMbgEfektivitasProgram = async (req: Request, res: Response) => {
  try {
    logger.info(
      `Fetching MBG efektivitas program for user ${(req as any).user.id} (${(req as any).user.username})`,
    );
    const data = await fetchEfektivitasProgram();
    return sendSuccess(res, data, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching MBG efektivitas program: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

/**
 * Get top-8 provinces by MBG penerima, comparing 2025 vs 2026.
 */
export const getMbgSebaranPenerima = async (req: Request, res: Response) => {
  try {
    logger.info(
      `Fetching MBG sebaran penerima for user ${(req as any).user.id} (${(req as any).user.username})`,
    );
    const data = await fetchSebaranPenerima();
    return sendSuccess(res, data, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching MBG sebaran penerima: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

/**
 * Get BGN cumulative monthly realization for 2025 and 2026 (kddept 128).
 */
export const getMbgRealisasiBgn = async (req: Request, res: Response) => {
  try {
    logger.info(
      `Fetching BGN realisasi for user ${(req as any).user.id} (${(req as any).user.username})`,
    );
    const data = await fetchRealisasiBgn();
    return sendSuccess(res, data, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching BGN realisasi: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

/**
 * Get MBG ranking by penerima manfaat per province with percentage share.
 */
export const getMbgPenerimaRankings = async (req: Request, res: Response) => {
  try {
    const { year } = (req as any).query as { year?: string };
    const selectedYear = year || "2026";
    logger.info(
      `Fetching MBG penerima rankings year=${selectedYear} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    const rankings = await fetchMbgPenerimaRankings(selectedYear);
    return sendSuccess(res, rankings, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching MBG penerima rankings: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);
    return sendServerError(res, "Database error");
  }
};

/**
 * Get Realisasi per Jenis Belanja data for bar chart
 * Returns data grouped by Jenis Belanja (51, 52, 53, 57) with Pagu DIPA and Realisasi values
 * Behavior preserved from legacy JS implementation.
 */
export const getRealisasiPerJenisBelanja = async (req: Request, res: Response) => {
  try {
    const { kanwil, year } = (req as any).query as { kanwil?: string; year?: string };
    const selectedYear = year || "2026";

    logger.info(
      `Fetching Realisasi per Jenis Belanja with kanwil: ${kanwil}, year: ${selectedYear} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    // Generate cache key based on kanwil and year filter
    const cacheKey = `realisasiPerJenisBelanja_${kanwil || "all"}_${selectedYear}`;

    // Check if data exists in cache
    const cachedData = await cache.get(cacheKey);
    if (cachedData) {
      logger.info(
        `Returning cached Realisasi per Jenis Belanja data for kanwil: ${kanwil}, year: ${selectedYear}`,
      );
      return res.json({
        success: true,
        data: cachedData,
        cached: true,
      });
    }

    // Test database connection first
    try {
      await sequelize.authenticate();
    } catch (dbError: any) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
    }

    const formattedData = await fetchJenisBelanja(kanwil, selectedYear);

    logger.info(
      `Realisasi per Jenis Belanja data successfully retrieved for user ${(req as any).user.id}`,
    );

    // Cache the data for future requests
    await cache.set(cacheKey, formattedData, { ttl: 12 * 60 * 60 });
    logger.info(`Realisasi per Jenis Belanja data cached with key: ${cacheKey}`);

    return res.json({ success: true, data: formattedData });
  } catch (error: any) {
    logger.error(`Error fetching Realisasi per Jenis Belanja: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);
    // Do not return mock data; surface server error instead
    return sendServerError(res, "Database error");
  }
};

/**
 * Get Realisasi K/L dengan Pagu Program Terbesar data for bar chart
 * Returns top 5 programs with highest Pagu DIPA
 */
export const getRealisasiKLPaguProgramTerbesar = async (req: Request, res: Response) => {
  try {
    const { kanwil, year } = (req as any).query as { kanwil?: string; year?: string };
    const selectedYear = year || "2026";

    logger.info(
      `Fetching Realisasi K/L dengan Pagu Program Terbesar with kanwil: ${kanwil}, year: ${selectedYear} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    const cacheKey = `realisasiKLPaguProgramTerbesar_${kanwil || "all"}_${selectedYear}`;
    const cachedData = await cache.get(cacheKey);
    if (cachedData) {
      logger.info(
        `Returning cached Realisasi K/L dengan Pagu Program Terbesar data for kanwil: ${kanwil}, year: ${selectedYear}`,
      );
      return res.json({ success: true, data: cachedData, cached: true });
    }

    try {
      await sequelize.authenticate();
    } catch (dbError: any) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
    }

    const programData = await fetchKLPaguProgramTerbesar(kanwil, selectedYear);

    await cache.set(cacheKey, programData, { ttl: 12 * 60 * 60 });
    logger.info(`K/L dengan Pagu Program Terbesar data cached with key: ${cacheKey}`);

    return res.json({ success: true, data: programData });
  } catch (error: any) {
    logger.error(`Error fetching K/L dengan Pagu Program Terbesar: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);
    // Do not return mock data; surface server error instead
    return sendServerError(res, "Database error");
  }
};

/**
 * Get Tren Realisasi Bulanan Per Jenis Belanja data for line chart
 * Returns monthly realization data grouped by expense types (jenis belanja)
 */
export const getTrenRealisasiBulananPerJenisBelanja = async (req: Request, res: Response) => {
  try {
    const { kanwil, year } = (req as any).query as { kanwil?: string; year?: string };
    const selectedYear = year || "2026";

    logger.info(
      `Fetching Tren Realisasi Bulanan Per Jenis Belanja with kanwil: ${kanwil}, year: ${selectedYear} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    const cacheKey = `trenRealisasiBulananPerJenisBelanja_${kanwil || "all"}_${selectedYear}`;
    const cachedData = await cache.get(cacheKey);
    if (cachedData) {
      logger.info(
        `Returning cached Tren Realisasi Bulanan Per Jenis Belanja data for kanwil: ${kanwil}, year: ${selectedYear}`,
      );
      return res.json({ success: true, data: cachedData, cached: true });
    }

    try {
      await sequelize.authenticate();
    } catch (dbError: any) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
    }

    const formattedData = await fetchTrenJenisBelanja(kanwil, selectedYear);

    await cache.set(cacheKey, formattedData, { ttl: 12 * 60 * 60 });
    logger.info(`Tren Realisasi Bulanan Per Jenis Belanja data cached with key: ${cacheKey}`);

    return res.json({ success: true, data: formattedData });
  } catch (error: any) {
    logger.error(`Error fetching Tren Realisasi Bulanan Per Jenis Belanja: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);
    // Do not return mock data; surface server error instead
    return sendServerError(res, "Database error");
  }
};

/**
 * Get Realisasi K/L dengan Pagu DIPA Terbesar data for bar chart
 * Returns top 5 K/L (Kementerian/Lembaga) with highest Pagu DIPA
 */
export const getRealisasiKLPaguTerbesar = async (req: Request, res: Response) => {
  try {
    const { kanwil, year } = (req as any).query as { kanwil?: string; year?: string };
    const selectedYear = year || "2026";

    logger.info(
      `Fetching Realisasi K/L dengan Pagu DIPA Terbesar with kanwil: ${kanwil}, year: ${selectedYear} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    const cacheKey = `realisasiKLPaguTerbesar_${kanwil || "all"}_${selectedYear}`;
    const cachedData = await cache.get(cacheKey);
    if (cachedData) {
      logger.info(
        `Returning cached Realisasi K/L dengan Pagu DIPA Terbesar data for kanwil: ${kanwil}, year: ${selectedYear}`,
      );
      return res.json({ success: true, data: cachedData, cached: true });
    }

    try {
      await sequelize.authenticate();
    } catch (dbError: any) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
    }

    const klData = await fetchKLPaguTerbesar(kanwil, selectedYear);

    await cache.set(cacheKey, klData, { ttl: 12 * 60 * 60 });
    logger.info(`K/L dengan Pagu DIPA Terbesar data cached with key: ${cacheKey}`);

    return res.json({ success: true, data: klData });
  } catch (error: any) {
    logger.error(`Error fetching K/L dengan Pagu DIPA Terbesar: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);
    // Do not return mock data; surface server error instead
    return sendServerError(res, "Database error");
  }
};

/**
 * Get Persentase Realisasi per K/L (Kementerian/Lembaga)
 * Returns percentage of realization vs pagu for each K/L
 */
export const getPersentaseRealisasiKL = async (req: Request, res: Response) => {
  try {
    const { kanwil, year } = (req as any).query as { kanwil?: string; year?: string };
    const selectedYear = year || "2026";

    logger.info(
      `Fetching Persentase Realisasi K/L with kanwil: ${kanwil}, year: ${selectedYear} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    const cacheKey = `persentaseRealisasiKL_${kanwil || "all"}_${selectedYear}`;
    const cachedData = await cache.get(cacheKey);
    if (cachedData) {
      logger.info(
        `Returning cached Persentase Realisasi K/L data for kanwil: ${kanwil}, year: ${selectedYear}`,
      );
      return res.json({ success: true, data: cachedData, cached: true });
    }

    try {
      await sequelize.authenticate();
    } catch (dbError: any) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
    }

    const data = await fetchPersenKL(kanwil, selectedYear);

    await cache.set(cacheKey, data, { ttl: 12 * 60 * 60 });

    return res.json({ success: true, data });
  } catch (error: any) {
    logger.error(`Error fetching Persentase Realisasi K/L: ${error.message}`);
    // Do not return mock data; surface server error instead
    return sendServerError(res, "Database error");
  }
};

/**
 * Get Realisasi K/L per Fungsi
 */
export const getRealisasiKLPerFungsi = async (req: Request, res: Response) => {
  try {
    const { kanwil, year } = (req as any).query as { kanwil?: string; year?: string };
    const selectedYear = year || "2026";

    logger.info(
      `Fetching Realisasi K/L per Fungsi with kanwil: ${kanwil}, year: ${selectedYear} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    const cacheKey = `realisasiKLPerFungsi_${kanwil || "all"}_${selectedYear}`;
    const cached = await cache.get(cacheKey);
    if (cached) {
      logger.info(
        `Returning cached Realisasi K/L per Fungsi for kanwil: ${kanwil}, year: ${selectedYear}`,
      );
      return res.json({ success: true, data: cached, cached: true });
    }

    let whereClause =
      "WHERE a.kddept <> '999' AND LEFT(a.kdakun, 2) IN ('51','52','53','57') AND a.kdfungsi IS NOT NULL";
    const replacements: any = {};
    if (kanwil && kanwil !== "all") {
      whereClause += " AND a.kdkanwil = :kanwil";
      (replacements as any).kanwil = kanwil;
    }

    try {
      await sequelize.authenticate();
    } catch (dbError: any) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
    }

    const sql = `
      SELECT
          a.kdfungsi AS kode_fungsi,
          b.nmfungsi AS nama_fungsi,
          sum(pagu_dipa) AS pagu_dipa,
          sum(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) AS realisasi
      FROM monev${selectedYear}.pagu_real_detail_harian_dipa_apbn_${selectedYear} a
      LEFT JOIN dbref.t_fungsi_${selectedYear} b ON a.kdfungsi=b.kdfungsi
      ${whereClause}
      GROUP BY a.kdfungsi, b.nmfungsi
      ORDER BY a.kdfungsi ASC;
    `;

    const results: any[] = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    const items = results.map((r: any) => ({
      kode_fungsi: String((r as any).kode_fungsi),
      nama_fungsi: (r as any).nama_fungsi || `Fungsi ${(r as any).kode_fungsi}`,
      pagu_dipa: parseInt((r as any).pagu_dipa) || 0,
      realisasi: parseInt((r as any).realisasi) || 0,
    }));

    const categories = items.map((it) => `${it.kode_fungsi.padStart(2, "0")} - ${it.nama_fungsi}`);
    const formatted = {
      categories,
      series: [
        { name: "Pagu DIPA", data: items.map((it) => it.pagu_dipa) },
        { name: "Realisasi", data: items.map((it) => it.realisasi) },
      ],
      raw: items,
    };

    await cache.set(cacheKey, formatted, { ttl: 12 * 60 * 60 });

    return res.json({ success: true, data: formatted });
  } catch (error: any) {
    logger.error(`Error fetching Realisasi K/L per Fungsi: ${error.message}`);
    // Do not return mock data; surface server error instead
    return sendServerError(res, "Database error");
  }
};

/**
 * Get Program Dashboard Data
 * Returns program data based on program type (prioritas/strategis) and year
 */
export const getProgramData = async (req: Request, res: Response) => {
  // Immediate debug logging
  logger.info(`[DEBUG] getProgramData called at ${new Date().toISOString()}`);
  console.log(
    `[DEBUG] getProgramData called - programType: ${req.query.programType}, year: ${req.query.year}`,
  );

  try {
    const { programType, year } = (req as any).query as { programType?: string; year?: string };

    logger.info(
      `Fetching program data with programType: ${programType}, year: ${year} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    // Validate inputs
    const validYears = ["2023", "2024", "2025", "2026"];
    const validProgramTypes = ["prioritas", "strategis"];

    if (!year || !validYears.includes(year)) {
      return res.status(400).json({
        success: false,
        message: "Invalid or missing year parameter. Must be 2023, 2024, 2025, or 2026.",
      });
    }

    if (!programType || !validProgramTypes.includes(programType)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or missing programType parameter. Must be "prioritas" or "strategis".',
      });
    }

    // Generate cache key
    const cacheKey = generateCacheKey("programData", { programType, year });

    // Check cache first
    const cachedResult = await cache.get(cacheKey);
    if (cachedResult) {
      logger.info(`Cache HIT for program-data: ${cacheKey}`);
      return sendSuccess(res, cachedResult, "Success (cached)", 200, { cached: true });
    }

    logger.info(`Cache MISS for program-data: ${cacheKey}`);

    // Build the query depending on programType
    const isStrategis = programType === "strategis";
    const query = isStrategis
      ? `
      SELECT
        z.*,
        b.sat,
        b.vol,
        b.realfisik1, b.persen1,
        b.realfisik2, b.persen2,
        b.realfisik3, b.persen3,
        b.realfisik4, b.persen4,
        b.realfisik5, b.persen5,
        b.realfisik6, b.persen6,
        b.realfisik7, b.persen7,
        b.realfisik8, b.persen8,
        b.realfisik9, b.persen9,
        b.realfisik10, b.persen10,
        b.realfisik11, b.persen11,
        b.realfisik12, b.persen12
      FROM (
        SELECT
          a.kddept, a.nmdept,
          a.kdunit, a.nmunit,
          a.kdsatker, a.nmsatker,
          a.kddekon, a.nmdekon,
          a.kdprogram, a.nmprogram,
          a.kdgiat, a.nmgiat,
          a.kdoutput, a.nmoutput,
          a.kdsoutput, a.ursoutput,
          a.kdkanwil, a.nmkanwil,
          a.kdkppn, a.nmkppn,
          a.kdlokasi, a.nmlokasi,
          a.kdkabkota, a.nmkabkota,
          a.kdprogis, a.nmprogis,
          SUM(a.pagu) AS pagu,
          SUM(a.real1) AS real1,
          SUM(a.real2) AS real2,
          SUM(a.real3) AS real3,
          SUM(a.real4) AS real4,
          SUM(a.real5) AS real5,
          SUM(a.real6) AS real6,
          SUM(a.real7) AS real7,
          SUM(a.real8) AS real8,
          SUM(a.real9) AS real9,
          SUM(a.real10) AS real10,
          SUM(a.real11) AS real11,
          SUM(a.real12) AS real12,
          SUM(a.blokir) AS blokir
        FROM monev${year}.smry_program_strategis_${year} a
        GROUP BY
          a.kddept, a.nmdept,
          a.kdunit, a.nmunit,
          a.kdsatker, a.nmsatker,
          a.kddekon, a.nmdekon,
          a.kdprogram, a.nmprogram,
          a.kdgiat, a.nmgiat,
          a.kdoutput, a.nmoutput,
          a.kdsoutput, a.ursoutput,
          a.kdkanwil, a.nmkanwil,
          a.kdkppn, a.nmkppn,
          a.kdlokasi, a.nmlokasi,
          a.kdkabkota, a.nmkabkota,
          a.kdprogis, a.nmprogis
      ) z
      LEFT JOIN monev${year}.pagu_output_${year}_new b ON z.kdsatker = b.kdsatker
        AND z.kdprogram = b.kdprogram
        AND z.kdgiat = b.kdgiat
        AND z.kdoutput = b.kdoutput
        AND z.kdsoutput = b.kdsoutput
      ORDER BY
        z.kdprogis,
        z.kdprogram,
        z.kdgiat,
        z.kdoutput,
        z.kdsoutput
    `
      : `
      SELECT
        z.*,
        b.sat,
        b.vol,
        b.realfisik1, b.persen1,
        b.realfisik2, b.persen2,
        b.realfisik3, b.persen3,
        b.realfisik4, b.persen4,
        b.realfisik5, b.persen5,
        b.realfisik6, b.persen6,
        b.realfisik7, b.persen7,
        b.realfisik8, b.persen8,
        b.realfisik9, b.persen9,
        b.realfisik10, b.persen10,
        b.realfisik11, b.persen11,
        b.realfisik12, b.persen12
      FROM (
        SELECT
          a.kddept, a.nmdept,
          a.kdunit, a.nmunit,
          a.kdsatker, a.nmsatker,
          a.kddekon, a.nmdekon,
          a.kdprogram, a.nmprogram,
          a.kdgiat, a.nmgiat,
          a.kdoutput, a.nmoutput,
          a.kdsoutput, a.nmsoutput,
          a.kdkanwil, a.nmkanwil,
          a.kdkppn, a.nmkppn,
          a.kdlokasi, a.nmlokasi,
          a.kdkabkota, a.nmkabkota,
          a.kdpriopres, a.nmpriopres,
          SUM(a.pagu) AS pagu,
          SUM(a.real1) AS real1,
          SUM(a.real2) AS real2,
          SUM(a.real3) AS real3,
          SUM(a.real4) AS real4,
          SUM(a.real5) AS real5,
          SUM(a.real6) AS real6,
          SUM(a.real7) AS real7,
          SUM(a.real8) AS real8,
          SUM(a.real9) AS real9,
          SUM(a.real10) AS real10,
          SUM(a.real11) AS real11,
          SUM(a.real12) AS real12,
          SUM(a.blokir) AS blokir
        FROM monev${year}.smry_prioritas_presiden_${year} a
        GROUP BY
          a.kddept, a.nmdept,
          a.kdunit, a.nmunit,
          a.kdsatker, a.nmsatker,
          a.kddekon, a.nmdekon,
          a.kdprogram, a.nmprogram,
          a.kdgiat, a.nmgiat,
          a.kdoutput, a.nmoutput,
          a.kdsoutput, a.nmsoutput,
          a.kdkanwil, a.nmkanwil,
          a.kdkppn, a.nmkppn,
          a.kdlokasi, a.nmlokasi,
          a.kdkabkota, a.nmkabkota,
          a.kdpriopres, a.nmpriopres
      ) z
      LEFT JOIN monev${year}.pagu_output_${year}_new b
        ON z.kdsatker = b.kdsatker
        AND z.kdprogram = b.kdprogram
        AND z.kdgiat = b.kdgiat
        AND z.kdoutput = b.kdoutput
        AND z.kdsoutput = b.kdsoutput
      ORDER BY
        z.kdpriopres,
        z.kdprogram,
        z.kdgiat,
        z.kdoutput,
        z.kdsoutput
    `;
    const programData = await fetchProgramData(programType as any, year);

    // Cache the result for 12 hours
    await cache.set(cacheKey, programData, { ttl: 12 * 60 * 60 });

    return sendSuccess(res, programData, "Success", 200, {});
  } catch (error: any) {
    logger.error(`Error fetching program data: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);
    return sendServerError(res, "Database error");
  }
};

/**
 * Get Efisiensi Data per K/L
 * Returns efisiensi data based on spending review from monev database
 */
export const getEfisiensiData = async (req: Request, res: Response) => {
  try {
    const { year } = (req as any).query as { year?: string };

    logger.info(
      `Fetching efisiensi data with year: ${year} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    // Default year to 2026 if not provided
    const selectedYear = year || "2026";

    // Generate cache key
    const cacheKey = `efisiensi_${selectedYear}`;

    // Check cache first
    const cachedResult = await cache.get(cacheKey);
    if (cachedResult) {
      logger.info(`Cache HIT for efisiensi data: ${cacheKey}`);
      return sendSuccess(res, cachedResult, "Success (cached)", 200, { cached: true });
    }

    logger.info(`Cache MISS for efisiensi data: ${cacheKey}`);

    // Test database connection
    try {
      await sequelizeMonev.authenticate();
      logger.info(`✅ Database connection successful`);
    } catch (dbError: any) {
      logger.error(`❌ Database connection failed: ${dbError.message}`);
      logger.error(`❌ Stack: ${dbError.stack}`);
      throw new Error("Database connection failed");
    }

    // Check if table exists
    try {
      const tableCheck: any = await sequelizeMonev.query(
        `SELECT EXISTS (
          SELECT FROM information_schema.tables
          WHERE table_schema = 'spending_review'
          AND table_name = 'dt_review_${selectedYear}'
        ) as table_exists`,
        { type: QueryTypes.SELECT },
      );
      logger.info(`Table check result: ${JSON.stringify(tableCheck)}`);

      if (!tableCheck[0]?.table_exists) {
        logger.error(`❌ Table spending_review.dt_review_${selectedYear} does not exist!`);
        throw new Error(`Table spending_review.dt_review_${selectedYear} not found`);
      }

      logger.info(`✅ Table spending_review.dt_review_${selectedYear} exists`);
    } catch (tableError: any) {
      logger.error(`❌ Table check failed: ${tableError.message}`);
      logger.error(`❌ Stack: ${tableError.stack}`);
      throw tableError;
    }

    // PostgreSQL version of the query
    // All columns exist: kddept, nmdept, pagu, blokir, persetujuan, potensi_efisiensi_reviewer, potensi_efisiensi
    const sql = `
      SELECT
        z.kddept,
        z.nmdept,
        COALESCE(SUM(z.pagu), 0) AS total_pagu,
        COALESCE(SUM(z.blokir), 0) AS total_blokir,
        CASE
          WHEN COALESCE(SUM(z.pagu), 0) = 0 THEN 0
          ELSE ROUND(
            (COALESCE(SUM(z.nilai_efisiensi), 0)::numeric /
             NULLIF(COALESCE(SUM(z.pagu), 0), 0)::numeric) * 100,
            2
          )
        END AS avg_potensi_efisiensi,
        ROUND(COALESCE(SUM(z.nilai_efisiensi), 0), 2) AS total_nilai_efisiensi
      FROM (
        SELECT
          a.kddept,
          a.nmdept,
          COALESCE(a.pagu, 0) AS pagu,
          COALESCE(a.blokir, 0) AS blokir,
          COALESCE(
            CASE
              WHEN a.persetujuan IS NULL THEN a.potensi_efisiensi_reviewer
              ELSE a.potensi_efisiensi
            END,
            0
          ) AS potensi_efisiensi,
          ROUND(
            (
              COALESCE(
                CASE
                  WHEN a.persetujuan IS NULL THEN a.potensi_efisiensi_reviewer
                  ELSE a.potensi_efisiensi
                END,
                0
              ) * COALESCE(a.pagu, 0)
            )::numeric,
            -3
          ) AS nilai_efisiensi
        FROM spending_review.dt_review_${selectedYear} a
        WHERE a.kddept IS NOT NULL AND a.kddept <> ''
      ) z
      GROUP BY z.kddept, z.nmdept
      ORDER BY z.nmdept ASC
    `;

    logger.info(`Executing PostgreSQL query for efisiensi data`);

    const results: any[] = await sequelizeMonev.query(sql, { type: QueryTypes.SELECT });

    // Format the results
    const formattedData = results.map((row: any) => ({
      kddept: row.kddept,
      nmdept: row.nmdept,
      total_pagu: parseInt(row.total_pagu) || 0,
      total_blokir: parseInt(row.total_blokir) || 0,
      avg_potensi_efisiensi: parseFloat(row.avg_potensi_efisiensi) || 0,
      total_nilai_efisiensi: parseInt(row.total_nilai_efisiensi) || 0,
    }));

    logger.info(`Efisiensi data successfully retrieved for ${formattedData.length} K/L`);

    // Cache the result for 12 hours
    await cache.set(cacheKey, formattedData, { ttl: 12 * 60 * 60 });

    return sendSuccess(res, formattedData, "Success", 200, {});
  } catch (error: any) {
    logger.error(`Error fetching efisiensi data: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);
    return sendServerError(res, "Database error");
  }
};

// ---------------------------------------------------------------------------
// Lokus MBG Rekap – province list + monthly data
// ---------------------------------------------------------------------------

export const getMbgLokusProvinsi = async (req: Request, res: Response) => {
  try {
    const { kdkanwil } = (req as any).query as { kdkanwil?: string };
    logger.info(
      `Fetching lokus provinsi (kdkanwil=${kdkanwil ?? "all"}) for user ${(req as any).user.id}`,
    );
    const data = await fetchLokusProvinsi(kdkanwil);
    return sendSuccess(res, data as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching lokus provinsi: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

export const getMbgLokusData = async (req: Request, res: Response) => {
  try {
    const { prov, tahun, kdkanwil } = (req as any).query as {
      prov?: string;
      tahun?: string;
      kdkanwil?: string;
    };
    const selectedTahun = tahun || "2025";
    const provList = prov
      ? prov
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean)
      : [];

    logger.info(
      `Fetching lokus data (prov=${provList.join("|")}, tahun=${selectedTahun}, kdkanwil=${kdkanwil ?? "all"}) for user ${(req as any).user.id}`,
    );
    const data = await fetchLokusData(provList, selectedTahun, kdkanwil);
    return sendSuccess(res, data as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching lokus data: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

export const getMbgLokusExport = async (req: Request, res: Response) => {
  try {
    logger.info(`Fetching lokus export all data for user ${(req as any).user.id}`);
    const data = await fetchLokusExportAll();
    return sendSuccess(res, data as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching lokus export: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

// ---------------------------------------------------------------------------
// OWID – NTP/NTN
// ---------------------------------------------------------------------------

export const getOwidNtpKategori = async (req: Request, res: Response) => {
  try {
    const { tahun = "2025" } = (req as any).query as { tahun?: string };
    const data = await fetchNtpKategori(tahun);
    return sendSuccess(res, { kategori: data } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching NTP kategori: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

export const getOwidNtpProvinsi = async (req: Request, res: Response) => {
  try {
    const { tahun = "2025", kdkanwil } = (req as any).query as {
      tahun?: string;
      kdkanwil?: string;
    };
    const data = await fetchNtpProvinsi(tahun, kdkanwil);
    return sendSuccess(res, { provinsi: data } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching NTP provinsi: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

export const getOwidNtpData = async (req: Request, res: Response) => {
  try {
    const {
      tahun = "2025",
      provinsi,
      kategori,
      kdkanwil,
    } = (req as any).query as {
      tahun?: string;
      provinsi?: string;
      kategori?: string;
      kdkanwil?: string;
    };
    const provList = provinsi
      ? provinsi
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean)
      : [];
    const kat = kategori || "Petani";
    const rows = await fetchNtpData(provList, kat, tahun, kdkanwil);
    return sendSuccess(res, { rows } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching NTP data: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

export const getOwidNtpExport = async (req: Request, res: Response) => {
  try {
    const rows = await fetchNtpExport();
    return sendSuccess(res, { rows } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching NTP export: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

// ---------------------------------------------------------------------------
// OWID – PDRB
// ---------------------------------------------------------------------------

export const getOwidPdrbKategori = async (req: Request, res: Response) => {
  try {
    const { tahun = "2025" } = (req as any).query as { tahun?: string };
    const data = await fetchPdrbKategori(tahun);
    return sendSuccess(res, { kategori: data } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching PDRB kategori: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

export const getOwidPdrbProvinsi = async (req: Request, res: Response) => {
  try {
    const { tahun = "2025", kdkanwil } = (req as any).query as {
      tahun?: string;
      kdkanwil?: string;
    };
    const data = await fetchPdrbProvinsi(tahun, kdkanwil);
    return sendSuccess(res, { provinsi: data } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching PDRB provinsi: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

export const getOwidPdrbData = async (req: Request, res: Response) => {
  try {
    const {
      tahun = "2025",
      provinsi,
      kategori,
      kdkanwil,
    } = (req as any).query as {
      tahun?: string;
      provinsi?: string;
      kategori?: string;
      kdkanwil?: string;
    };
    const provList = provinsi
      ? provinsi
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean)
      : [];
    const kat = kategori || "A Pertanian, Kehutanan dan Perikanan";
    const rows = await fetchPdrbData(provList, kat, tahun, kdkanwil);
    return sendSuccess(res, { rows } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching PDRB data: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

export const getOwidPdrbExport = async (req: Request, res: Response) => {
  try {
    const rows = await fetchPdrbExport();
    return sendSuccess(res, { rows } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching PDRB export: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

// ---------------------------------------------------------------------------
// OWID – Komoditas
// ---------------------------------------------------------------------------

export const getOwidKomoditasKategori = async (req: Request, res: Response) => {
  try {
    const { tahun = "2025" } = (req as any).query as { tahun?: string };
    const data = await fetchKomoditasKategori(tahun);
    return sendSuccess(res, { kategori: data } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching Komoditas kategori: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

export const getOwidKomoditasProvinsi = async (req: Request, res: Response) => {
  try {
    const { tahun = "2025", kdkanwil } = (req as any).query as {
      tahun?: string;
      kdkanwil?: string;
    };
    const data = await fetchKomoditasProvinsi(tahun, kdkanwil);
    return sendSuccess(res, { provinsi: data } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching Komoditas provinsi: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

export const getOwidKomoditasData = async (req: Request, res: Response) => {
  try {
    const {
      tahun = "2025",
      provinsi,
      kategori,
      kdkanwil,
    } = (req as any).query as {
      tahun?: string;
      provinsi?: string;
      kategori?: string;
      kdkanwil?: string;
    };
    const provList = provinsi
      ? provinsi
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean)
      : [];
    const kat = kategori || "Beras Premium";
    const rows = await fetchKomoditasData(provList, kat, tahun, kdkanwil);
    return sendSuccess(res, { rows } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching Komoditas data: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

export const getOwidKomoditasExport = async (req: Request, res: Response) => {
  try {
    const rows = await fetchKomoditasExport();
    return sendSuccess(res, { rows } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching Komoditas export: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

// ---------------------------------------------------------------------------
// MBG – Petugas
// ---------------------------------------------------------------------------

export const getMbgPetugasProvinsi = async (req: Request, res: Response) => {
  try {
    const { kdkanwil, year } = (req as any).query as { kdkanwil?: string; year?: string };
    const selectedYear = year || "2026";
    const data = await fetchPetugasProvinsi(selectedYear, kdkanwil);
    return sendSuccess(res, { provinsi: data } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching Petugas provinsi: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

export const getMbgPetugasData = async (req: Request, res: Response) => {
  try {
    const { provinsi, kdkanwil, year } = (req as any).query as {
      provinsi?: string;
      kdkanwil?: string;
      year?: string;
    };
    const selectedYear = year || "2026";
    if (!provinsi) {
      return sendSuccess(res, { rows: [] } as any, "Success", 200);
    }
    const rows = await fetchPetugasData(provinsi, selectedYear, kdkanwil);
    return sendSuccess(res, { rows } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching Petugas data: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

// ---------------------------------------------------------------------------
// MBG – SPPG
// ---------------------------------------------------------------------------

export const getMbgSppgKanwil = async (req: Request, res: Response) => {
  try {
    const { kdkanwil, year } = (req as any).query as { kdkanwil?: string; year?: string };
    const selectedYear = year || "2026";
    const data = await fetchSppgKanwil(selectedYear, kdkanwil);
    return sendSuccess(res, { kanwil: data } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching SPPG kanwil: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

export const getMbgSppgData = async (req: Request, res: Response) => {
  try {
    const { kanwil, kdkanwil, year } = (req as any).query as {
      kanwil?: string;
      kdkanwil?: string;
      year?: string;
    };
    const selectedYear = year || "2026";
    const kanwilList = kanwil
      ? kanwil
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean)
      : [];
    const rows = await fetchSppgData(kanwilList, selectedYear, kdkanwil);
    return sendSuccess(res, { rows } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching SPPG data: ${error.message}`);
    return sendServerError(res, "Database error");
  }
};

// MBG – Unduh Data (aggregate tables by category)
export const getMbgUnduhData = async (req: Request, res: Response) => {
  try {
    const { tabel, dateFrom, dateTo } = (req as any).query as {
      tabel?: string;
      dateFrom?: string;
      dateTo?: string;
    };
    if (!tabel) {
      return res.status(400).json({ success: false, message: "Parameter 'tabel' wajib diisi" });
    }
    const rows = await fetchUnduhData(tabel, dateFrom, dateTo);
    return sendSuccess(res, { data: rows } as any, "Success", 200);
  } catch (error: any) {
    logger.error(`Error fetching unduh data: ${error.message}`);
    return sendServerError(res, error.message || "Database error");
  }
};
