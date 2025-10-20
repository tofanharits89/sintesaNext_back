import type { Request, Response } from "express";
import logger from "../../../config/logger.js";
import sequelize from "../../../config/sequelize.js";
import sequelizeMonev2025 from "../../../config/sequelizeMonev2025.js";
import { QueryTypes } from "sequelize";
import { cache } from "../../../services/cache.js";
import {
  withCache,
  secondsUntilNextJakartaRollover,
  generateCacheKey,
} from "../../../utils/cacheHelpers.js";
import { sendSuccess, sendServerError } from "../../../utils/responseHelpers.js";

/**
 * Get dashboard quick statistics
 * Returns APBN-related metrics: Jumlah DIPA, Pagu APBN, Pagu DIPA, Realisasi, Blokir, Sisa Pagu DIPA
 * Behavior preserved from legacy JS implementation.
 */
export const getQuickStats = async (req: Request, res: Response) => {
  try {
    const { kanwil } = (req as any).query as { kanwil?: string };

    logger.info(
      `Fetching quick stats with kanwil filter: ${kanwil} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    // Generate cache key based on kanwil filter
    const cacheKey = generateCacheKey("quickStats", { kanwil });

    // Check cache first
    const cachedResult = await cache.get(cacheKey);
    if (cachedResult) {
      logger.info(`Cache HIT for quick-stats: ${cacheKey}`);
      return sendSuccess(res, cachedResult, "Success (cached)", 200, { cached: true });
    }

    logger.info(`Cache MISS for quick-stats: ${cacheKey}`);
    const result = await (async () => {
      // Build WHERE clause for kanwil filtering
      let whereClause = "WHERE kddept <> '999'";
      if (kanwil && kanwil !== "all") {
        whereClause += ` AND kdkanwil = '${kanwil}'`;
      }

      // Queries will use monev2025 database connection

      // Queries (using monev2025 database connection)
      const jumlahDipaQuery = `
          SELECT COUNT(DISTINCT kdsatker) as count
          FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025
          ${whereClause}
        `;

      const paguApbnQuery = `
          SELECT COALESCE(SUM(pagu_apbn), 0) as total
          FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025
          ${whereClause}
        `;

      const paguDipaQuery = `
          SELECT COALESCE(SUM(pagu_dipa), 0) as total
          FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025
          ${whereClause}
        `;

      const realisasiQuery = `
          SELECT COALESCE(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7 + real8 + real9 + real10 + real11 + real12), 0) as total
          FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025
          ${whereClause}
        `;

      const blokirQuery = `
          SELECT COALESCE(SUM(blokir), 0) as total
          FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025
          ${whereClause}
        `;

      logger.info("Executing monev2025 database queries...");

      const [jumlahDipaResult]: any = await sequelizeMonev2025.query(jumlahDipaQuery, {
        type: QueryTypes.SELECT,
      });
      logger.info(`Jumlah DIPA query result: ${JSON.stringify(jumlahDipaResult)}`);

      const [paguApbnResult]: any = await sequelizeMonev2025.query(paguApbnQuery, {
        type: QueryTypes.SELECT,
      });
      logger.info(`Pagu APBN query result: ${JSON.stringify(paguApbnResult)}`);

      const [paguDipaResult]: any = await sequelizeMonev2025.query(paguDipaQuery, {
        type: QueryTypes.SELECT,
      });
      logger.info(`Pagu DIPA query result: ${JSON.stringify(paguDipaResult)}`);

      const [realisasiResult]: any = await sequelizeMonev2025.query(realisasiQuery, {
        type: QueryTypes.SELECT,
      });
      logger.info(`Realisasi query result: ${JSON.stringify(realisasiResult)}`);

      const [blokirResult]: any = await sequelizeMonev2025.query(blokirQuery, { type: QueryTypes.SELECT });
      logger.info(`Blokir query result: ${JSON.stringify(blokirResult)}`);

      // Calculate Sisa Pagu DIPA
      const paguDipa = parseInt(paguDipaResult.total) || 0;
      const realisasi = parseInt(realisasiResult.total) || 0;
      const blokir = parseInt(blokirResult.total) || 0;
      const sisaPaguDipa = paguDipa - realisasi - blokir;

      const quickStats = {
        jumlahDipa: parseInt(jumlahDipaResult.count) || 0,
        paguApbn: parseInt(paguApbnResult.total) || 0,
        paguDipa: paguDipa,
        realisasi: realisasi,
        blokir: blokir,
        sisaPaguDipa: sisaPaguDipa,
      };

      logger.info(`Dashboard quick stats result: ${JSON.stringify(quickStats)}`);
      logger.info(
        `Dashboard quick stats requested by user ${(req as any).user.id} (${(req as any).user.username})`,
      );

      return quickStats;
    })();

    // Cache the result for 12 hours
    await cache.set(cacheKey, result, { ttl: 12 * 60 * 60 });

    // Set meta headers for Next proxy so UI can show "Terakhir diperbarui"
    try {
      const ttlSeconds = 12 * 60 * 60;
      const nowUtcMs = Date.now();
      const expiresUtcIso = new Date(nowUtcMs + ttlSeconds * 1000).toISOString();
      // Provide current UTC instant; frontend formats to Asia/Jakarta
      const jakartaIso = new Date(nowUtcMs).toISOString();
      (res as any).setHeader?.("x-as-of-jakarta", jakartaIso);
      (res as any).setHeader?.("x-cache-expires-at-utc", expiresUtcIso);
      (res as any).setHeader?.("x-cache-maxage", String(ttlSeconds));
    } catch {}

    return sendSuccess(res, result, "Success", 200, {});
  } catch (error: any) {
    logger.error(`Error fetching dashboard quick stats: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);
    // Do not return mock data; surface server error instead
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
    const { kanwil } = (req as any).query as { kanwil?: string };

    logger.info(
      `Fetching Realisasi per Jenis Belanja with kanwil filter: ${kanwil} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    // Generate cache key based on kanwil filter
    const cacheKey = `realisasiPerJenisBelanja_${kanwil || "all"}`;

    // Check if data exists in cache
    const cachedData = await cache.get(cacheKey);
    if (cachedData) {
      logger.info(`Returning cached Realisasi per Jenis Belanja data for kanwil: ${kanwil}`);
      return res.json({
        success: true,
        data: cachedData,
        cached: true,
      });
    }

    // Build WHERE clause for kanwil filtering
    let whereClause = "WHERE kddept <> '999' and (LEFT(kdakun, 2)) IN ('51','52','53','57')";
    if (kanwil && kanwil !== "all") {
      whereClause += ` AND kdkanwil = '${kanwil}'`;
    }

    // Test database connection first
    try {
      await sequelize.authenticate();
    } catch (dbError: any) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
    }

    // Query for Realisasi per Jenis Belanja
    const realisasiPerJenisBelanjaQuery = `
      SELECT
        (LEFT(kdakun, 2)) AS jenis_belanja,
        sum(pagu_dipa) AS pagu_dipa,
        sum(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) AS realisasi
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025
      ${whereClause}
      GROUP BY (LEFT(kdakun, 2))
      ORDER BY (LEFT(kdakun, 2)) ASC
    `;

    // Execute query
    const results: any[] = await sequelizeMonev2025.query(realisasiPerJenisBelanjaQuery, {
      type: QueryTypes.SELECT,
    });

    // Map jenis_belanja codes to proper labels
    const jenisBelanjaLabels: Record<string | number, string> = {
      51: "51 - Pegawai",
      52: "52 - Barang",
      53: "53 - Modal",
      57: "57 - Bansos",
    };

    // Transform data for bar chart format
    const chartData = results.map((item: any) => ({
      jenis_belanja: (item as any).jenis_belanja,
      label:
        jenisBelanjaLabels[(item as any).jenis_belanja] || `Jenis ${(item as any).jenis_belanja}`,
      pagu_dipa: parseFloat((item as any).pagu_dipa) || 0,
      realisasi: parseFloat((item as any).realisasi) || 0,
    }));

    const formattedData = {
      categories: chartData.map((item) => item.label),
      series: [
        { name: "Pagu DIPA", data: chartData.map((item) => item.pagu_dipa) },
        { name: "Realisasi", data: chartData.map((item) => item.realisasi) },
      ],
      raw: chartData,
    };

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
    const { kanwil } = (req as any).query as { kanwil?: string };

    logger.info(
      `Fetching Realisasi K/L dengan Pagu Program Terbesar with kanwil filter: ${kanwil} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    const cacheKey = `realisasiKLPaguProgramTerbesar_${kanwil || "all"}`;
    const cachedData = await cache.get(cacheKey);
    if (cachedData) {
      logger.info(
        `Returning cached Realisasi K/L dengan Pagu Program Terbesar data for kanwil: ${kanwil}`,
      );
      return res.json({ success: true, data: cachedData, cached: true });
    }

    let whereClause = "WHERE a.kddept <> '999'";
    if (kanwil && kanwil !== "all") {
      whereClause += ` AND a.kdkanwil = '${kanwil}'`;
    }

    try {
      await sequelize.authenticate();
    } catch (dbError: any) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
    }

    const klPaguProgramTerbesarQuery = `
      SELECT
        a.kdprogram AS kode_program,
        b.nmprogram AS nama_program,
        sum(pagu_dipa) AS pagu_dipa,
        sum(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) AS realisasi
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 a
      LEFT JOIN dbref.t_program_2025 b ON a.kddept=b.kddept AND a.kdunit=b.kdunit AND a.kdprogram = b.kdprogram
      ${whereClause}
      GROUP BY a.kdprogram, b.nmprogram
      ORDER BY sum(pagu_dipa) DESC
      LIMIT 5
    `;

    const results: any[] = await sequelizeMonev2025.query(klPaguProgramTerbesarQuery, {
      type: QueryTypes.SELECT,
    });
    const programData = results.map((item: any) => ({
      kode_program: (item as any).kode_program,
      nama_program: (item as any).nama_program || `Program ${(item as any).kode_program}`,
      pagu_dipa: parseInt((item as any).pagu_dipa) || 0,
      realisasi: parseInt((item as any).realisasi) || 0,
    }));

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
    const { kanwil } = (req as any).query as { kanwil?: string };

    logger.info(
      `Fetching Tren Realisasi Bulanan Per Jenis Belanja with kanwil filter: ${kanwil} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    const cacheKey = `trenRealisasiBulananPerJenisBelanja_${kanwil || "all"}`;
    const cachedData = await cache.get(cacheKey);
    if (cachedData) {
      logger.info(
        `Returning cached Tren Realisasi Bulanan Per Jenis Belanja data for kanwil: ${kanwil}`,
      );
      return res.json({ success: true, data: cachedData, cached: true });
    }

    let whereClause = "WHERE a.kddept <> '999' AND LEFT(kdakun, 2) IN ('51', '52', '53', '57')";
    if (kanwil && kanwil !== "all") {
      whereClause += ` AND a.kdkanwil = '${kanwil}'`;
    }

    try {
      await sequelize.authenticate();
    } catch (dbError: any) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
    }

    const trenRealisasiBulananQuery = `
      SELECT
        LEFT(kdakun, 2) as jenis_belanja,
        sum(real1) AS jan,
        sum(real2) AS feb,
        sum(real3) AS mar,
        sum(real4) AS apr,
        sum(real5) AS mei,
        sum(real6) AS jun,
        sum(real7) AS jul,
        sum(real8) AS agt,
        sum(real9) AS sep,
        sum(real10) AS okt,
        sum(real11) AS nov,
        sum(real12) AS des
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 a
      ${whereClause}
      GROUP BY LEFT(kdakun, 2)
      ORDER BY LEFT(kdakun, 2) ASC
    `;

    const results: any[] = await sequelizeMonev2025.query(trenRealisasiBulananQuery, {
      type: QueryTypes.SELECT,
    });

    const jenisBelanjaLabels: Record<string | number, string> = {
      51: "51 - Pegawai",
      52: "52 - Barang",
      53: "53 - Modal",
      57: "57 - Bansos",
    };

    const chartData = results.map((item: any) => ({
      jenis_belanja: (item as any).jenis_belanja,
      label:
        jenisBelanjaLabels[(item as any).jenis_belanja] || `Jenis ${(item as any).jenis_belanja}`,
      jan: parseFloat((item as any).jan) || 0,
      feb: parseFloat((item as any).feb) || 0,
      mar: parseFloat((item as any).mar) || 0,
      apr: parseFloat((item as any).apr) || 0,
      mei: parseFloat((item as any).mei) || 0,
      jun: parseFloat((item as any).jun) || 0,
      jul: parseFloat((item as any).jul) || 0,
      agt: parseFloat((item as any).agt) || 0,
      sep: parseFloat((item as any).sep) || 0,
      okt: parseFloat((item as any).okt) || 0,
      nov: parseFloat((item as any).nov) || 0,
      des: parseFloat((item as any).des) || 0,
    }));

    const formattedData = {
      categories: [
        "Jan",
        "Feb",
        "Mar",
        "Apr",
        "Mei",
        "Jun",
        "Jul",
        "Agt",
        "Sep",
        "Okt",
        "Nov",
        "Des",
      ],
      series: chartData.map((item) => ({
        name: item.label,
        data: [
          item.jan,
          item.feb,
          item.mar,
          item.apr,
          item.mei,
          item.jun,
          item.jul,
          item.agt,
          item.sep,
          item.okt,
          item.nov,
          item.des,
        ],
      })),
      raw: chartData,
    };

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
    const { kanwil } = (req as any).query as { kanwil?: string };

    logger.info(
      `Fetching Realisasi K/L dengan Pagu DIPA Terbesar with kanwil filter: ${kanwil} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    const cacheKey = `realisasiKLPaguTerbesar_${kanwil || "all"}`;
    const cachedData = await cache.get(cacheKey);
    if (cachedData) {
      logger.info(
        `Returning cached Realisasi K/L dengan Pagu DIPA Terbesar data for kanwil: ${kanwil}`,
      );
      return res.json({ success: true, data: cachedData, cached: true });
    }

    let whereClause = "WHERE a.kddept <> '999'";
    if (kanwil && kanwil !== "all") {
      whereClause += ` AND a.kdkanwil = '${kanwil}'`;
    }

    try {
      await sequelize.authenticate();
    } catch (dbError: any) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
    }

    const klPaguTerbesarQuery = `
      SELECT
        a.kddept AS kode_kementerian,
        b.nmdept AS nama_kementerian,
        sum(pagu_dipa) AS pagu_dipa,
        sum(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) AS realisasi
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 a
      LEFT JOIN dbref.t_dept_2025 b ON a.kddept = b.kddept
      ${whereClause}
      GROUP BY a.kddept, b.nmdept
      ORDER BY sum(pagu_dipa) DESC
      LIMIT 5
    `;

    const results: any[] = await sequelizeMonev2025.query(klPaguTerbesarQuery, { type: QueryTypes.SELECT });

    const klData = results.map((item: any) => ({
      kode_kementerian: (item as any).kode_kementerian,
      nama_kementerian:
        (item as any).nama_kementerian || `Kementerian ${(item as any).kode_kementerian}`,
      pagu_dipa: parseInt((item as any).pagu_dipa) || 0,
      realisasi: parseInt((item as any).realisasi) || 0,
    }));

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
    const { kanwil } = (req as any).query as { kanwil?: string };

    logger.info(
      `Fetching Persentase Realisasi K/L with kanwil filter: ${kanwil} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    const cacheKey = `persentaseRealisasiKL_${kanwil || "all"}`;
    const cachedData = await cache.get(cacheKey);
    if (cachedData) {
      logger.info(`Returning cached Persentase Realisasi K/L data for kanwil: ${kanwil}`);
      return res.json({ success: true, data: cachedData, cached: true });
    }

    let whereClause = "WHERE a.kddept <> '999' AND LEFT(a.kdakun, 2) IN ('51', '52', '53', '57')";
    const replacements: any = {};
    if (kanwil && kanwil !== "all") {
      whereClause += ` AND a.kdkanwil = :kanwil`;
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
        a.kddept AS kode_ba,
        b.nmdept AS nama_ba,
        (SUM(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) / NULLIF(SUM(pagu_dipa), 0)) AS persentase
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 a
      LEFT JOIN dbref.t_dept_2025 b ON a.kddept=b.kddept
      ${whereClause}
      GROUP BY a.kddept, b.nmdept
      HAVING (SUM(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) / NULLIF(SUM(pagu_dipa), 0)) IS NOT NULL
      ORDER BY a.kddept ASC;
    `;

    const results: any[] = await sequelizeMonev2025.query(sql, { type: QueryTypes.SELECT, replacements });

    const data = results.map((item: any) => ({
      kode_ba: String((item as any).kode_ba),
      nama_ba: (item as any).nama_ba || `K/L ${(item as any).kode_ba}`,
      persentase:
        Math.round((parseFloat((item as any).persentase) * 100 + Number.EPSILON) * 100) / 100,
    }));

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
    const { kanwil } = (req as any).query as { kanwil?: string };

    logger.info(
      `Fetching Realisasi K/L per Fungsi with kanwil filter: ${kanwil} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    const cacheKey = `realisasiKLPerFungsi_${kanwil || "all"}`;
    const cached = await cache.get(cacheKey);
    if (cached) {
      logger.info(`Returning cached Realisasi K/L per Fungsi for kanwil: ${kanwil}`);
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
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 a
      LEFT JOIN dbref.t_fungsi_2025 b ON a.kdfungsi=b.kdfungsi
      ${whereClause}
      GROUP BY a.kdfungsi, b.nmfungsi
      ORDER BY a.kdfungsi ASC;
    `;

    const results: any[] = await sequelizeMonev2025.query(sql, { type: QueryTypes.SELECT, replacements });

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
  try {
    const { programType, year } = (req as any).query as { programType?: string; year?: string };

    logger.info(
      `Fetching program data with programType: ${programType}, year: ${year} for user ${(req as any).user.id} (${(req as any).user.username})`,
    );

    // Validate inputs
    const validYears = ['2023', '2024', '2025'];
    const validProgramTypes = ['prioritas', 'strategis'];
    
    if (!year || !validYears.includes(year)) {
      return res.status(400).json({ 
        success: false, 
        message: 'Invalid or missing year parameter. Must be 2023, 2024, or 2025.' 
      });
    }

    if (!programType || !validProgramTypes.includes(programType)) {
      return res.status(400).json({ 
        success: false, 
        message: 'Invalid or missing programType parameter. Must be "prioritas" or "strategis".' 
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
    const isStrategis = programType === 'strategis';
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

    logger.info("Executing program data query...");
    const results: any[] = await sequelizeMonev2025.query(query, {
      type: QueryTypes.SELECT,
    });

    logger.info(`Query returned ${results.length} rows`);
    if (results.length > 0) {
      const sampleRow = results[0];
      if (isStrategis) {
        logger.info(`Sample row - kdprogis: "${sampleRow.kdprogis}", nmprogis: "${sampleRow.nmprogis}"`);
      } else {
        logger.info(`Sample row - kdpriopres: "${sampleRow.kdpriopres}", nmpriopres: "${sampleRow.nmpriopres}"`);
      }
      logger.info(`Sample row - kdsoutput: "${sampleRow.kdsoutput}", nmsoutput/ursoutput: "${sampleRow.nmsoutput || sampleRow.ursoutput}"`);
      logger.info(`Sample row - vol: ${sampleRow.vol}, realfisik1: ${sampleRow.realfisik1}`);
      logger.info(`Sample row keys: ${Object.keys(sampleRow).join(', ')}`);
    } else {
      logger.warn('Query returned 0 rows! Check if the table exists and has data.');
    }

    // Aggregate data by nmpriopres and keep sub-output details
    const aggregatedData: Record<string, any> = {};

    results.forEach((row: any) => {
      const programName = isStrategis ? (row.nmprogis || 'Unknown Program') : (row.nmpriopres || 'Unknown Program');
      const programId = isStrategis ? (row.kdprogis || programName) : (row.kdpriopres || programName);
      
      if (!aggregatedData[programId]) {
        aggregatedData[programId] = {
          id: programId,
          title: programName,
          code: programId,
          pagu: 0,
          realisasi: 0,
          blokir: 0,
          subOutputs: [],
        };
      }

      // Aggregate pagu
      aggregatedData[programId].pagu += parseFloat(row.pagu) || 0;

      // Aggregate realisasi (sum of real1 to real12)
      const realisasi = (
        (parseFloat(row.real1) || 0) +
        (parseFloat(row.real2) || 0) +
        (parseFloat(row.real3) || 0) +
        (parseFloat(row.real4) || 0) +
        (parseFloat(row.real5) || 0) +
        (parseFloat(row.real6) || 0) +
        (parseFloat(row.real7) || 0) +
        (parseFloat(row.real8) || 0) +
        (parseFloat(row.real9) || 0) +
        (parseFloat(row.real10) || 0) +
        (parseFloat(row.real11) || 0) +
        (parseFloat(row.real12) || 0)
      );
      aggregatedData[programId].realisasi += realisasi;

      // Aggregate blokir
      aggregatedData[programId].blokir += parseFloat(row.blokir) || 0;

      // Aggregate sub-output details by kdsoutput
      const subOutputName = row.nmsoutput ?? row.ursoutput;
      const subOutputKey = row.kdsoutput || subOutputName || 'unknown';
      
      if (!aggregatedData[programId].subOutputMap) {
        aggregatedData[programId].subOutputMap = new Map();
      }
      
      if (!aggregatedData[programId].subOutputMap.has(subOutputKey)) {
        aggregatedData[programId].subOutputMap.set(subOutputKey, {
          kdsoutput: row.kdsoutput || '-',
          nmsoutput: subOutputName || '-',
          vol: 0,
          realisasiFisik: 0,
        });
      }
      
      const subOutput = aggregatedData[programId].subOutputMap.get(subOutputKey);
      
      // Sum volume output
      subOutput.vol += parseFloat(row.vol) || 0;
      
      // Sum realisasi fisik
      const realisasiFisik = (
        (parseFloat(row.realfisik1) || 0) +
        (parseFloat(row.realfisik2) || 0) +
        (parseFloat(row.realfisik3) || 0) +
        (parseFloat(row.realfisik4) || 0) +
        (parseFloat(row.realfisik5) || 0) +
        (parseFloat(row.realfisik6) || 0) +
        (parseFloat(row.realfisik7) || 0) +
        (parseFloat(row.realfisik8) || 0) +
        (parseFloat(row.realfisik9) || 0) +
        (parseFloat(row.realfisik10) || 0) +
        (parseFloat(row.realfisik11) || 0) +
        (parseFloat(row.realfisik12) || 0)
      );
      subOutput.realisasiFisik += realisasiFisik;
    });

    // Convert subOutputMap to array for each program
    Object.values(aggregatedData).forEach((program: any) => {
      if (program.subOutputMap) {
        program.subOutputs = Array.from(program.subOutputMap.values());
        delete program.subOutputMap;
      }
    });

    // Convert to array and calculate sisa pagu
    const programData = Object.values(aggregatedData).map((program: any) => ({
      ...program,
      sisaPagu: program.pagu - program.realisasi,
      // Add row numbers to sub-outputs
      subOutputs: program.subOutputs.map((subOutput: any, idx: number) => ({
        no: idx + 1,
        ...subOutput,
      })),
    }));

    logger.info(`Program data successfully retrieved: ${programData.length} programs`);
    programData.forEach((program: any) => {
      logger.info(`Program ${program.title}: ${program.subOutputs.length} sub-outputs`);
    });

    // Cache the result for 12 hours
    await cache.set(cacheKey, programData, { ttl: 12 * 60 * 60 });

    return sendSuccess(res, programData, "Success", 200, {});
  } catch (error: any) {
    logger.error(`Error fetching program data: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);
    return sendServerError(res, "Database error");
  }
};
