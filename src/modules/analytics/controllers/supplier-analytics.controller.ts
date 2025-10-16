import type { Request, Response } from "express";
import logger from '../../../config/logger.js';
import sequelizeMonev2025 from '../../../config/sequelizeMonev2025.js';
import { QueryTypes } from "sequelize";

/**
 * Utility to run a query and catch errors, returning undefined on failure
 */
async function safeQuery<T = any>(sql: string, replacements?: Record<string, any>): Promise<T[] | undefined> {
  try {
    const rows = await sequelizeMonev2025.query(sql, {
      type: QueryTypes.SELECT,
      ...(replacements ? { replacements } : {}),
    });
    return rows as T[];
  } catch (e: any) {
    logger.error(`[SupplierAnalytics] Query failed: ${e?.message}`);
    logger.debug(`[SupplierAnalytics] SQL failed: ${sql}`);
    return undefined;
  }
}

export const getColumns = async (_req: Request, res: Response) => {
  try {
    // PostgreSQL compatible query to get column names
    const cols = await safeQuery<any>(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_schema = 'data_analytics' 
      AND table_name = 'pa_supplier_tren'
      ORDER BY ordinal_position
    `);
    const columns = (cols || []).map((c: any) => c.column_name || c.Field || c.field || c.COLUMN_NAME).filter(Boolean);
    return res.json({ success: true, data: { columns } });
  } catch (e: any) {
    return res.status(500).json({ success: false, message: e?.message || "Failed to fetch columns" });
  }
};

export const getHealth = async (_req: Request, res: Response) => {
  try {
    // Try a simple COUNT(*) query to validate connectivity and table presence
    const rows = (await safeQuery<any>(
      `SELECT COUNT(*) AS cnt FROM data_analytics.pa_supplier_tren LIMIT 1`
    )) || [];
    const cnt = Number(rows?.[0]?.cnt || 0);
    return res.json({ success: true, data: { connected: true, rowCount: cnt } });
  } catch (e: any) {
    logger.error(`[SupplierAnalytics] Health error: ${e?.message}`);
    return res.status(500).json({ success: false, message: e?.message || "Health check failed" });
  }
};

export const getDashboard = async (req: Request, res: Response) => {
  try {
    const { year } = (req as any).query as { year?: string };
    const yearNum = year && /^\d{4}$/.test(year) ? parseInt(year, 10) : undefined;
    const whereClause = yearNum
      ? `WHERE ("TAHUN" = :yearStr OR ("TANGGAL_KONTRAK" IS NOT NULL AND EXTRACT(YEAR FROM "TANGGAL_KONTRAK")::INTEGER = :yearNum))`
      : ``;
    const replacements = yearNum ? { yearStr: String(yearNum), yearNum } : undefined;

    // Basic totals using known columns
    const totalsSql = `
      SELECT 
        COUNT(DISTINCT "NAMA_VENDOR") AS total_vendors,
        COUNT(DISTINCT "NOMOR_KONTRAK") AS total_kontrak_count,
        COALESCE(SUM("NILAI_KONTRAK"),0) AS total_kontrak_value,
        COALESCE(SUM(CASE WHEN "NILAI_KONTRAK" IS NOT NULL AND "NILAI_KONTRAK" > 0 THEN "NILAI_SPM" ELSE 0 END),0) AS total_spm_value
      FROM data_analytics.pa_supplier_tren
      ${whereClause}
    `;
    const [totals] = (await safeQuery<any>(totalsSql, replacements)) || [{}];

    const kontrakVal = Number(totals?.total_kontrak_value || 0);
    const spmVal = Number(totals?.total_spm_value || 0);
    const realizationRatio = kontrakVal > 0 ? spmVal / kontrakVal : 0;

    // Distinct vendor counts for Kontraktual vs Non-Kontraktual
    // IMPORTANT: Use the same grouping key as total_vendors (NAMA_VENDOR) to keep sums consistent with UI.
    // "Kontraktual" means the vendor has at least one record with NILAI_KONTRAK > 0.
    // "Non-Kontraktual" means the vendor has NO records with NILAI_KONTRAK > 0.
    const vendorCountsSql = `
      SELECT 
        SUM(CASE WHEN has_kontrak > 0 THEN 1 ELSE 0 END) AS vendor_kontraktual,
        SUM(CASE WHEN has_kontrak = 0 THEN 1 ELSE 0 END) AS vendor_non_kontraktual
      FROM (
        SELECT 
          "NAMA_VENDOR" AS nama_vendor,
          SUM(CASE WHEN "NILAI_KONTRAK" IS NOT NULL AND "NILAI_KONTRAK" > 0 THEN 1 ELSE 0 END) AS has_kontrak
        FROM data_analytics.pa_supplier_tren
        ${whereClause}
        GROUP BY "NAMA_VENDOR"
      ) v
    `;
    const [vendorCounts] = (await safeQuery<any>(vendorCountsSql, replacements)) || [{}];

    // Top 10 vendors by kontrak/spm
    const topVendorsSql = `
      SELECT "NPWP_SUPPLIER", COALESCE("NAMA_VENDOR", "NPWP_SUPPLIER") AS nama_vendor,
             COALESCE(SUM("NILAI_KONTRAK"),0) AS total_kontrak,
             COALESCE(SUM(CASE WHEN "NILAI_KONTRAK" IS NOT NULL AND "NILAI_KONTRAK" > 0 THEN "NILAI_SPM" ELSE 0 END),0) AS total_spm
      FROM data_analytics.pa_supplier_tren
      ${whereClause}
      GROUP BY "NPWP_SUPPLIER", "NAMA_VENDOR"
      ORDER BY total_kontrak DESC
      LIMIT 10
    `;
    const topVendors = (await safeQuery<any>(topVendorsSql, replacements)) || [];

    const topVendorsBySpm = [...topVendors].sort((a, b) => Number(b.total_spm) - Number(a.total_spm));

    // Top 5 vendors by SPM where there is NO Kontrak (non-kontraktual)
    const nonKontraktualWhere = whereClause
      ? `${whereClause} AND ("NILAI_KONTRAK" IS NULL OR "NILAI_KONTRAK" <= 0)`
      : `WHERE ("NILAI_KONTRAK" IS NULL OR "NILAI_KONTRAK" <= 0)`;
    const topNonKontraktualSql = `
      SELECT "NPWP_SUPPLIER", COALESCE("NAMA_VENDOR", "NPWP_SUPPLIER") AS nama_vendor,
             COALESCE(SUM("NILAI_SPM"),0) AS total_spm
      FROM data_analytics.pa_supplier_tren
      ${nonKontraktualWhere}
      GROUP BY "NPWP_SUPPLIER", "NAMA_VENDOR"
      ORDER BY total_spm DESC
      LIMIT 5
    `;
    const topVendorsNonKontraktualBySpm = (await safeQuery<any>(topNonKontraktualSql, replacements)) || [];

    // New: Top vendors by distinct count of NOMOR_KONTRAK (Kontraktual)
    const kontrakCountWhere = whereClause
      ? `${whereClause} AND "NOMOR_KONTRAK" IS NOT NULL AND TRIM("NOMOR_KONTRAK") <> ''`
      : `WHERE "NOMOR_KONTRAK" IS NOT NULL AND TRIM("NOMOR_KONTRAK") <> ''`;
    const topByKontrakCountSql = `
      SELECT 
        "NPWP_SUPPLIER",
        COALESCE("NAMA_VENDOR", "NPWP_SUPPLIER") AS nama_vendor,
        COUNT(DISTINCT "NOMOR_KONTRAK") AS kontrak_count
      FROM data_analytics.pa_supplier_tren
      ${kontrakCountWhere}
      GROUP BY "NPWP_SUPPLIER", "NAMA_VENDOR"
      ORDER BY kontrak_count DESC
      LIMIT 5
    `;
    const topVendorsByKontrakCount = (await safeQuery<any>(topByKontrakCountSql, replacements)) || [];

    // New: Top vendors by transaction count for Non-Kontraktual (rows without NOMOR_KONTRAK)
    const nonKontrakTxnWhere = whereClause
      ? `${whereClause} AND ("NOMOR_KONTRAK" IS NULL OR TRIM("NOMOR_KONTRAK") = '')`
      : `WHERE ("NOMOR_KONTRAK" IS NULL OR TRIM("NOMOR_KONTRAK") = '')`;
    const topNonKontraktualByTxnCountSql = `
      SELECT 
        "NPWP_SUPPLIER",
        COALESCE("NAMA_VENDOR", "NPWP_SUPPLIER") AS nama_vendor,
        COUNT(*) AS txn_count
      FROM data_analytics.pa_supplier_tren
      ${nonKontrakTxnWhere}
      GROUP BY "NPWP_SUPPLIER", "NAMA_VENDOR"
      ORDER BY txn_count DESC
      LIMIT 5
    `;
    const topVendorsNonKontraktualByTxnCount = (await safeQuery<any>(topNonKontraktualByTxnCountSql, replacements)) || [];

    // Trend monthly and yearly if date columns exist
    // Attempt using TANGGAL_KONTRAK, else fallback to TAHUN only
    const trendByDateSql = `
      SELECT 
        EXTRACT(YEAR FROM "TANGGAL_KONTRAK")::INTEGER AS tahun,
        EXTRACT(MONTH FROM "TANGGAL_KONTRAK")::INTEGER AS bulan,
        COALESCE(SUM("NILAI_KONTRAK"),0) AS total_kontrak,
        COALESCE(SUM("NILAI_SPM"),0) AS total_spm
      FROM data_analytics.pa_supplier_tren
      WHERE "TANGGAL_KONTRAK" IS NOT NULL
      ${yearNum ? 'AND EXTRACT(YEAR FROM "TANGGAL_KONTRAK")::INTEGER = :yearNum' : ''}
      GROUP BY EXTRACT(YEAR FROM "TANGGAL_KONTRAK"), EXTRACT(MONTH FROM "TANGGAL_KONTRAK")
      ORDER BY EXTRACT(YEAR FROM "TANGGAL_KONTRAK") ASC, EXTRACT(MONTH FROM "TANGGAL_KONTRAK") ASC
    `;
    let trend = await safeQuery<any>(trendByDateSql, replacements);

    if (!trend || trend.length === 0) {
      const trendByYearOnly = await safeQuery<any>(`
        SELECT 
          "TAHUN" AS tahun,
          NULL AS bulan,
          COALESCE(SUM("NILAI_KONTRAK"),0) AS total_kontrak,
          COALESCE(SUM(CASE WHEN "NILAI_KONTRAK" IS NOT NULL AND "NILAI_KONTRAK" > 0 THEN "NILAI_SPM" ELSE 0 END),0) AS total_spm
        FROM data_analytics.pa_supplier_tren
        ${yearNum ? 'WHERE "TAHUN" = :yearStr' : ''}
        GROUP BY "TAHUN"
        ORDER BY "TAHUN" ASC
      `, replacements);
      trend = trendByYearOnly || [];
    }

    const data = {
      totals: {
        total_vendors: Number(totals?.total_vendors || 0),
        total_kontrak: Number(totals?.total_kontrak_count || 0),
        total_spm: spmVal,
        total_kontrak_value: kontrakVal,
        realization_ratio: Number.isFinite(realizationRatio) ? realizationRatio : 0,
        vendors_kontraktual: Number(vendorCounts?.vendor_kontraktual || 0),
        vendors_non_kontraktual: Number(vendorCounts?.vendor_non_kontraktual || 0),
      },
      top_vendors_by_kontrak: topVendors,
      top_vendors_by_spm: topVendorsBySpm,
      top_vendors_non_kontraktual_by_spm: topVendorsNonKontraktualBySpm,
      top_vendors_by_kontrak_count: topVendorsByKontrakCount,
      top_vendors_non_kontraktual_by_txn_count: topVendorsNonKontraktualByTxnCount,
      trend,
    };

    return res.json({ success: true, data });
  } catch (e: any) {
    logger.error(`[SupplierAnalytics] Dashboard error: ${e?.message}`);
    return res.json({ success: true, data: { totals: { total_vendors: 0, total_kontrak: 0, total_spm: 0, total_kontrak_value: 0, realization_ratio: 0 }, top_vendors_by_kontrak: [], top_vendors_by_spm: [], trend: [] }, warning: "Using fallback due to query error" });
  }
};

export const getProfile = async (req: Request, res: Response) => {
  try {
    const { npwp, vendor, limit = 50 } = (req as any).query as { npwp?: string; vendor?: string; limit?: string };
    if (!npwp && !vendor) {
      return res.status(400).json({ success: false, message: "Query parameter 'npwp' or 'vendor' is required" });
    }

    const q = npwp || vendor || "";
    const replacements = { q, like: `%${q}%`, limit: Math.min(200, Math.max(1, parseInt(String(limit) || "50"))) };

    const aggSql = `
      SELECT 
        "NPWP_SUPPLIER",
        COALESCE(MAX("NAMA_VENDOR"), "NPWP_SUPPLIER") AS nama_vendor,
        COUNT(*) AS total_records,
        COALESCE(SUM("NILAI_KONTRAK"),0) AS total_kontrak,
        COALESCE(SUM("NILAI_SPM"),0) AS total_spm,
        COUNT(DISTINCT "KODE_SATKER") AS distinct_satker,
        COUNT(DISTINCT "KODE_KPPN") AS distinct_kppn
      FROM data_analytics.pa_supplier_tren
      WHERE "NPWP_SUPPLIER" = :q OR "NAMA_VENDOR" LIKE :like
      GROUP BY "NPWP_SUPPLIER"
    `;
    const [agg] = (await safeQuery<any>(aggSql, replacements)) || [{}];

    // kontrak history by year/month if available
    let history = await safeQuery<any>(
      `SELECT 
          "NPWP_SUPPLIER",
          EXTRACT(YEAR FROM "TANGGAL_KONTRAK")::INTEGER AS tahun,
          EXTRACT(MONTH FROM "TANGGAL_KONTRAK")::INTEGER AS bulan,
          COALESCE(SUM("NILAI_KONTRAK"),0) AS total_kontrak,
          COALESCE(SUM("NILAI_SPM"),0) AS total_spm,
          COUNT(*) AS records
        FROM data_analytics.pa_supplier_tren
        WHERE "NPWP_SUPPLIER" = :q OR "NAMA_VENDOR" LIKE :like
        GROUP BY "NPWP_SUPPLIER", EXTRACT(YEAR FROM "TANGGAL_KONTRAK"), EXTRACT(MONTH FROM "TANGGAL_KONTRAK")
        ORDER BY tahun ASC, bulan ASC`,
      replacements,
    );

    if (!history || history.length === 0) {
      history = await safeQuery<any>(
        `SELECT 
            "NPWP_SUPPLIER",
            "TAHUN" AS tahun,
            NULL AS bulan,
            COALESCE(SUM("NILAI_KONTRAK"),0) AS total_kontrak,
            COALESCE(SUM("NILAI_SPM"),0) AS total_spm,
            COUNT(*) AS records
          FROM data_analytics.pa_supplier_tren
          WHERE "NPWP_SUPPLIER" = :q OR "NAMA_VENDOR" LIKE :like
          GROUP BY "NPWP_SUPPLIER", "TAHUN"
          ORDER BY tahun ASC`,
        replacements,
      );
    }

    // Raw kontrak list (limited)
    const rawKontrak = await safeQuery<any>(
      `SELECT * FROM data_analytics.pa_supplier_tren
       WHERE "NPWP_SUPPLIER" = :q OR "NAMA_VENDOR" LIKE :like
       ORDER BY "TANGGAL_KONTRAK" DESC, "NOMOR_KONTRAK" DESC
       LIMIT :limit`,
      replacements,
    );

    const realization_ratio = Number(agg?.total_kontrak || 0) > 0 ? Number(agg?.total_spm || 0) / Number(agg?.total_kontrak || 1) : 0;

    const data = {
      supplier: {
        npwp: agg?.NPWP_SUPPLIER || q,
        nama_vendor: agg?.nama_vendor || vendor || null,
        total_kontrak: Number(agg?.total_kontrak || 0),
        total_spm: Number(agg?.total_spm || 0),
        realization_ratio,
        satkers_served: Number(agg?.distinct_satker || 0),
        regions_served: Number(agg?.distinct_kppn || 0),
      },
      history: history || [],
      raw_kontrak: rawKontrak || [],
    };

    return res.json({ success: true, data });
  } catch (e: any) {
    logger.error(`[SupplierAnalytics] Profile error: ${e?.message}`);
    return res.status(500).json({ success: false, message: e?.message || "Failed to fetch profile" });
  }
};

export const getConcentration = async (req: Request, res: Response) => {
  try {
    const { level = "satker", top = 10 } = (req as any).query as { level?: string; top?: string };
    const topN = Math.min(50, Math.max(3, parseInt(String(top) || "10")));

    const groupKey = level === "ba" ? "\"KODE_BA\"" : "\"KODE_SATKER\"";
    const sql = `
      SELECT ${groupKey} AS group_key,
             COUNT(DISTINCT "NPWP_SUPPLIER") AS vendor_count,
             COALESCE(SUM("NILAI_KONTRAK"),0) AS total_kontrak,
             COALESCE(SUM("NILAI_SPM"),0) AS total_spm
      FROM data_analytics.pa_supplier_tren
      GROUP BY ${groupKey}
      ORDER BY total_kontrak DESC
      LIMIT ${topN}
    `;

    const rows = (await safeQuery<any>(sql)) || [];

    // Pareto 80/20 approx
    const sorted = [...rows].sort((a, b) => Number(b.total_kontrak) - Number(a.total_kontrak));
    const total = sorted.reduce((acc, r) => acc + Number(r.total_kontrak || 0), 0);
    let cum = 0;
    let idx = 0;
    for (; idx < sorted.length; idx++) {
      cum += Number(sorted[idx].total_kontrak || 0);
      if (total > 0 && cum / total >= 0.8) break;
    }

    return res.json({ success: true, data: { items: rows, paretoCount: idx + 1, totalKontrak: total } });
  } catch (e: any) {
    logger.error(`[SupplierAnalytics] Concentration error: ${e?.message}`);
    return res.status(500).json({ success: false, message: e?.message || "Failed to fetch concentration" });
  }
};

export const getAnomalies = async (req: Request, res: Response) => {
  try {
    const { lowRatio = 0.1, minKontrak = 1_000_000 } = (req as any).query as { lowRatio?: string; minKontrak?: string };
    const ratio = parseFloat(String(lowRatio));
    const minK = parseFloat(String(minKontrak));

    // Low realization vendors
    const lowRealization = (await safeQuery<any>(
      `SELECT "NPWP_SUPPLIER", COALESCE(MAX("NAMA_VENDOR"), "NPWP_SUPPLIER") AS nama_vendor,
              COALESCE(SUM("NILAI_KONTRAK"),0) AS total_kontrak,
              COALESCE(SUM("NILAI_SPM"),0) AS total_spm,
              (CASE WHEN COALESCE(SUM("NILAI_KONTRAK"),0) > 0 THEN COALESCE(SUM("NILAI_SPM"),0)/COALESCE(SUM("NILAI_KONTRAK"),0) ELSE 0 END) AS ratio
       FROM data_analytics.pa_supplier_tren
       GROUP BY "NPWP_SUPPLIER"
       HAVING total_kontrak >= :minK AND ratio < :ratio
       ORDER BY ratio ASC
       LIMIT 50`,
      { ratio, minK },
    )) || [];

    // Fragmentation: many small contracts across satkers
    const fragmentation = (await safeQuery<any>(
      `SELECT "NPWP_SUPPLIER", COALESCE(MAX("NAMA_VENDOR"), "NPWP_SUPPLIER") AS nama_vendor,
              COUNT(*) AS records,
              COUNT(DISTINCT "KODE_SATKER") AS distinct_satker,
              AVG("NILAI_KONTRAK") AS avg_kontrak
       FROM data_analytics.pa_supplier_tren
       GROUP BY "NPWP_SUPPLIER"
       HAVING distinct_satker >= 5 AND avg_kontrak < 100000000
       ORDER BY distinct_satker DESC, avg_kontrak ASC
       LIMIT 50`,
    )) || [];

    // SPM > KONTRAK checks, approximate per vendor-month
    const spmGtKontrak = (await safeQuery<any>(
      `SELECT "NPWP_SUPPLIER",
              COALESCE(MAX("NAMA_VENDOR"), "NPWP_SUPPLIER") AS nama_vendor,
              COALESCE(EXTRACT(YEAR FROM "TANGGAL_KONTRAK")::INTEGER, "TAHUN") AS tahun,
              EXTRACT(MONTH FROM "TANGGAL_KONTRAK")::INTEGER AS bulan,
              SUM("NILAI_KONTRAK") AS total_kontrak,
              SUM("NILAI_SPM") AS total_spm
       FROM data_analytics.pa_supplier_tren
       GROUP BY "NPWP_SUPPLIER", COALESCE(EXTRACT(YEAR FROM "TANGGAL_KONTRAK")::INTEGER, "TAHUN"), EXTRACT(MONTH FROM "TANGGAL_KONTRAK")
       HAVING SUM("NILAI_SPM") > SUM("NILAI_KONTRAK")
       ORDER BY tahun ASC, bulan ASC
       LIMIT 100`,
    )) || [];

    return res.json({ success: true, data: { lowRealization, fragmentation, spmGtKontrak } });
  } catch (e: any) {
    logger.error(`[SupplierAnalytics] Anomalies error: ${e?.message}`);
    return res.status(500).json({ success: false, message: e?.message || "Failed to fetch anomalies" });
  }
};

export const getClusters = async (_req: Request, res: Response) => {
  try {
    // Heuristic grouping
    const rows = (await safeQuery<any>(
      `SELECT "NPWP_SUPPLIER", COALESCE(MAX("NAMA_VENDOR"), "NPWP_SUPPLIER") AS nama_vendor,
              COALESCE(SUM("NILAI_KONTRAK"),0) AS total_kontrak,
              COALESCE(SUM("NILAI_SPM"),0) AS total_spm,
              COUNT(DISTINCT "KODE_SATKER") AS distinct_satker
       FROM data_analytics.pa_supplier_tren
       GROUP BY "NPWP_SUPPLIER"`,
    )) || [];

    const largeNational = rows.filter((r) => Number(r.total_kontrak) >= 1_000_000_000_000 || Number(r.distinct_satker) >= 20);
    const localSuppliers = rows.filter((r) => Number(r.total_kontrak) < 10_000_000_000 && Number(r.distinct_satker) <= 2);
    const anomalousVendors = rows.filter((r) => {
      const ratio = Number(r.total_kontrak) > 0 ? Number(r.total_spm) / Number(r.total_kontrak) : 0;
      return ratio < 0.05 || ratio > 1.2;
    });

    return res.json({ success: true, data: { largeNational, localSuppliers, anomalousVendors } });
  } catch (e: any) {
    logger.error(`[SupplierAnalytics] Clusters error: ${e?.message}`);
    return res.status(500).json({ success: false, message: e?.message || "Failed to fetch clusters" });
  }
};

export const getNetwork = async (_req: Request, res: Response) => {
  try {
    const edges = (await safeQuery<any>(
      `SELECT "NPWP_SUPPLIER", COALESCE(MAX("NAMA_VENDOR"), "NPWP_SUPPLIER") AS nama_vendor,
              "KODE_SATKER", "KODE_KPPN",
              COALESCE(SUM("NILAI_KONTRAK"),0) AS total_kontrak,
              COALESCE(SUM("NILAI_SPM"),0) AS total_spm
       FROM data_analytics.pa_supplier_tren
       GROUP BY "NPWP_SUPPLIER", "KODE_SATKER", "KODE_KPPN"
       ORDER BY total_kontrak DESC
       LIMIT 2000`,
    )) || [];

    // Build simple graph nodes/links
    const nodesMap = new Map<string, { id: string; label: string; type: string }>();
    const links: Array<{ source: string; target: string; value: number }> = [];

    for (const e of edges) {
      const vId = `v:${e.NPWP_SUPPLIER}`;
      const sId = `s:${e.KODE_SATKER}`;
      const kId = `k:${e.KODE_KPPN}`;

      if (!nodesMap.has(vId)) nodesMap.set(vId, { id: vId, label: e.nama_vendor || e.NPWP_SUPPLIER, type: "vendor" });
      if (e.KODE_SATKER && !nodesMap.has(sId)) nodesMap.set(sId, { id: sId, label: String(e.KODE_SATKER), type: "satker" });
      if (e.KODE_KPPN && !nodesMap.has(kId)) nodesMap.set(kId, { id: kId, label: String(e.KODE_KPPN), type: "kppn" });

      if (e.KODE_SATKER) links.push({ source: vId, target: sId, value: Number(e.total_kontrak || 0) });
      if (e.KODE_KPPN) links.push({ source: sId, target: kId, value: Number(e.total_kontrak || 0) });
    }

    return res.json({ success: true, data: { nodes: Array.from(nodesMap.values()), links } });
  } catch (e: any) {
    logger.error(`[SupplierAnalytics] Network error: ${e?.message}`);
    return res.status(500).json({ success: false, message: e?.message || "Failed to fetch network" });
  }
};
