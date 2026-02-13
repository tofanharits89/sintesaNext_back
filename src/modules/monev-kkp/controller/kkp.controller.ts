import { Request, Response } from "express";
import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import logger from "../../../config/logger.js";

export const getKkpKppn = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan, kdkppn, kdkanwil } = req.query as any;
    const user = (req as any).user;

    // RBAC: Robust role detection
    const userRole = String(user.role || "").toLowerCase();
    const isKppn = userRole === "kppn" || userRole === "3";
    const isKanwil = userRole === "kanwil_djpb" || userRole === "kanwil" || userRole === "2" || userRole.includes("kanwil");

    let filterKppn = kdkppn ? String(kdkppn).trim() : null;
    let filterKanwil = kdkanwil ? String(kdkanwil).trim() : null;

    // Debug: log user context before RBAC override
    logger.info(`[KKP-RBAC-DEBUG] getKkpKppn called by user=${user.username}, role=${user.role}, userRole=${userRole}, isKppn=${isKppn}, isKanwil=${isKanwil}, user.kdkanwil=${user.kdkanwil}, user.kdkppn=${user.kdkppn}, query.kdkanwil=${kdkanwil}, query.kdkppn=${kdkppn}`);

    if (isKppn) {
      filterKppn = String(user.kdkppn || "").trim() || null;
      filterKanwil = null; // Only filter by KPPN
      logger.info(`[KKP-RBAC] KPPN user detected: ${user.username}, forcing kdkppn=${filterKppn}`);

      // Defensive check: KPPN user must have kdkppn set
      if (!filterKppn) {
        logger.error(`[KKP-RBAC-ERROR] KPPN user ${user.username} has NULL/empty kdkppn field! This would show all data across kanwils.`);
        return res.status(403).json({
          success: false,
          message: "User account configuration error: kdkppn is not set. Please contact administrator."
        });
      }
    } else if (isKanwil) {
      filterKanwil = String(user.kdkanwil || "").trim() || null;
      filterKppn = null; // Only filter by Kanwil, ignore any query kppn param
      logger.info(`[KKP-RBAC] Kanwil user detected: ${user.username}, forcing kdkanwil=${filterKanwil}`);
    }

    logger.info(`[KKP-RBAC-DEBUG] Final filters: filterKanwil=${filterKanwil}, filterKppn=${filterKppn}`);

    const schema = `monev${tahun}`;

    // SQL Helper for filters
    const buildFilter = (column: string, paramName: string) => {
      return `AND (TRIM(${column}) = :${paramName} OR TRIM(LEADING '0' FROM ${column}) = TRIM(LEADING '0' FROM :${paramName}))`;
    };

    const triwulanFilterMon = triwulan ? `AND a.triwulan = :triwulan` : "";
    const triwulanFilterRek = triwulan ? `AND b.triwulan = :triwulan` : "";

    const kppnFilterMon = filterKppn ? buildFilter("a.kdkppn", "kdkppn") : "";
    const kppnFilterRek = filterKppn ? buildFilter("b.kdkppn", "kdkppn") : "";

    const kanwilFilterMon = filterKanwil ? buildFilter("a.kdkanwil", "kdkanwil") : "";
    const kanwilFilterRek = filterKanwil ? buildFilter("b.kdkanwil", "kdkanwil") : "";

    const sql = `
      WITH monitoring_agg AS (
        SELECT
          TRIM(a.kdsatker) as kdsatker,
          MAX(a.kddept) as kddept,
          MAX(a.nmsatker) as nmsatker,
          MAX(a.kdkppn) as kdkppn,
          MAX(a.nmkppn) as nmkppn,
          MAX(a.kdkanwil) as kdkanwil,
          MAX(a.nmkanwil) as nmkanwil,
          MAX(a.bank_penerbit) as bank_penerbit,
          MAX(a.jenis_kkp) as jenis_kkp,
          COUNT(DISTINCT a.nomor_kartu) AS jumlah_kartu,
          SUM(a.total_transaksi) AS total_trans
        FROM "${schema}"."monitoring_kkp_${tahun}" a
        WHERE 1=1
        ${triwulanFilterMon}
        ${kppnFilterMon}
        ${kanwilFilterMon}
        GROUP BY
          TRIM(a.kdsatker)
      ),

      rekap_agg AS (
        SELECT
          TRIM(b.kdsatker) as kdsatker,
          MAX(b.nilai_up_kkp) AS nilai_up_kkp,
          MAX(b.nilai_total_up) AS nilai_total_up,
          MAX(b.nilai_gup_kkp) AS nilai_gup_kkp
        FROM "${schema}"."rekap_kkp_${tahun}" b
        WHERE 1=1
        ${triwulanFilterRek}
        ${kppnFilterRek}
        ${kanwilFilterRek}
        GROUP BY
          TRIM(b.kdsatker)
      ),

      sp2d_agg AS (
        SELECT
          TRIM(c."KDSATKER") AS kdsatker,
          SUM(c."RUPIAH") AS nilai_trans_sp2d
        FROM "${schema}"."pa_realisasi_${tahun}" c
        WHERE c."JENSPM" ILIKE '%KKP%'
          AND EXTRACT(YEAR FROM c."TGSP2D") = ${tahun}
          ${triwulan ? `AND EXTRACT(QUARTER FROM c."TGSP2D") = :triwulan` : ""}
        GROUP BY
          TRIM(c."KDSATKER")
      )

      SELECT
        m.kddept,
        m.kdsatker,
        m.nmsatker,
        m.kdkppn,
        m.nmkppn,
        m.kdkanwil,
        m.nmkanwil,
        m.bank_penerbit,
        m.jenis_kkp,
        m.jumlah_kartu,
        COALESCE(r.nilai_up_kkp, 0) as nilai_up_kkp,
        ROUND(COALESCE(r.nilai_up_kkp, 0) * 100.0 / NULLIF(COALESCE(r.nilai_total_up, 0), 0), 2) AS porsi_up_kkp_dari_total_up,
        m.total_trans,
        COALESCE(r.nilai_gup_kkp, 0) as nilai_gup_kkp,
        COALESCE(s.nilai_trans_sp2d, 0) AS nilai_trans_sp2d
      FROM monitoring_agg m
      LEFT JOIN rekap_agg r ON m.kdsatker = r.kdsatker
      LEFT JOIN sp2d_agg s ON m.kdsatker = s.kdsatker
      ORDER BY m.kdkppn, m.kdsatker;
    `;

    const replacements: any = { triwulan };
    if (filterKppn) replacements.kdkppn = filterKppn;
    if (filterKanwil) replacements.kdkanwil = filterKanwil;

    const data = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    logger.info(`[KKP-RBAC-DEBUG] getKkpKppn returned ${data.length} rows for user=${user.username}, filterKanwil=${filterKanwil}, filterKppn=${filterKppn}`);
    if (data.length > 0) {
      const firstRow = data[0] as any;
      logger.info(`[KKP-RBAC-DEBUG] First row kdkanwil=${firstRow.kdkanwil}, kdkppn=${firstRow.kdkppn}`);
    }

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error: any) {
    logger.error("Error in getKkpKppn:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

/**
 * Get KKP monitoring summary per KPPN for Kanwil level
 */
export const getKkpMonitoringKppn = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan, kdkanwil } = req.query as any;
    const user = (req as any).user;

    // RBAC: Robust role detection
    const userRole = String(user.role || "").toLowerCase();
    const isKppn = userRole === "kppn" || userRole === "3";
    const isKanwil = userRole === "kanwil_djpb" || userRole === "kanwil" || userRole === "2" || userRole.includes("kanwil");

    let filterKanwil = kdkanwil ? String(kdkanwil).trim() : null;
    let filterKppn = null;

    // Debug: log user context before RBAC override
    logger.info(`[KKP-Mon-RBAC-DEBUG] getKkpMonitoringKppn called by user=${user.username}, role=${user.role}, isKanwil=${isKanwil}, isKppn=${isKppn}, user.kdkanwil=${user.kdkanwil}, query.kdkanwil=${kdkanwil}`);

    if (isKppn) {
      filterKppn = String(user.kdkppn || "").trim() || null;
      filterKanwil = null;
      logger.info(`[KKP-Mon-RBAC] KPPN user detected: ${user.username}, forcing kdkppn=${filterKppn}`);

      // Defensive check: KPPN user must have kdkppn set
      if (!filterKppn) {
        logger.error(`[KKP-Mon-RBAC-ERROR] KPPN user ${user.username} has NULL/empty kdkppn field! This would show all data across kanwils.`);
        return res.status(403).json({
          success: false,
          message: "User account configuration error: kdkppn is not set. Please contact administrator."
        });
      }
    } else if (isKanwil) {
      filterKanwil = String(user.kdkanwil || "").trim() || null;
      logger.info(`[KKP-Mon-RBAC] Kanwil user detected: ${user.username}, forcing kdkanwil=${filterKanwil}`);
    }

    logger.info(`[KKP-Mon-RBAC-DEBUG] Final filters: filterKanwil=${filterKanwil}, filterKppn=${filterKppn}`);

    const schema = `monev${tahun}`;

    const triwulanFilterMon = triwulan ? `AND a.triwulan = :triwulan` : "";
    const kanwilFilterMon = filterKanwil ? `AND (TRIM(a.kdkanwil) = :kdkanwil OR TRIM(LEADING '0' FROM a.kdkanwil) = TRIM(LEADING '0' FROM :kdkanwil))` : "";
    const kppnFilterMon = filterKppn ? `AND (TRIM(a.kdkppn) = :kdkppn OR TRIM(LEADING '0' FROM a.kdkppn) = TRIM(LEADING '0' FROM :kdkppn))` : "";

    const sql = `
      SELECT
        a.kdkppn,
        MAX(a.nmkppn) as nmkppn,
        COUNT(DISTINCT a.kdsatker) as jumlah_satker_up_kkp,
        COUNT(DISTINCT CASE WHEN s.nilai_trans_sp2d > 0 THEN a.kdsatker END) as jumlah_satker_transaksi,
        SUM(COALESCE(s.nilai_trans_sp2d, 0)) as nilai_transaksi
      FROM "${schema}"."monitoring_kkp_${tahun}" a
      LEFT JOIN (
        SELECT
          TRIM(c."KDSATKER") AS kdsatker,
          SUM(c."RUPIAH") AS nilai_trans_sp2d
        FROM "${schema}"."pa_realisasi_${tahun}" c
        WHERE c."JENSPM" ILIKE '%KKP%'
          AND EXTRACT(YEAR FROM c."TGSP2D") = ${tahun}
          ${triwulan ? `AND EXTRACT(QUARTER FROM c."TGSP2D") = :triwulan` : ""}
        GROUP BY
          TRIM(c."KDSATKER")
      ) s ON TRIM(a.kdsatker) = s.kdsatker
      WHERE 1=1
      ${triwulanFilterMon}
      ${kanwilFilterMon}
      ${kppnFilterMon}
      GROUP BY
        a.kdkppn
      ORDER BY
        a.kdkppn;
    `;

    const replacements: any = { triwulan };
    if (filterKanwil) replacements.kdkanwil = filterKanwil;
    if (filterKppn) replacements.kdkppn = filterKppn;

    const data = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    logger.info(`[KKP-Mon-RBAC-DEBUG] getKkpMonitoringKppn returned ${data.length} rows for user=${user.username}, filterKanwil=${filterKanwil}, filterKppn=${filterKppn}`);
    if (data.length > 0) {
      const sample = (data as any[]).slice(0, 3).map((r: any) => r.kdkppn).join(', ');
      logger.info(`[KKP-Mon-RBAC-DEBUG] Sample kdkppn values: ${sample}`);
    }

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error: any) {
    logger.error("Error in getKkpMonitoringKppn:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

/**
 * Get KKP monitoring summary per Kanwil for Direktorat PA level
 */
export const getKkpMonitoringKanwil = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan, kdkanwil } = req.query as any;
    const user = (req as any).user;

    const userRole = String(user.role || "").toLowerCase();
    // ditpa, super_admin, co_admin get unfiltered nationwide data
    const isDitpa = userRole === "ditpa" || userRole === "super_admin" || userRole === "co_admin";
    const isKanwil = userRole === "kanwil_djpb" || userRole === "kanwil" || userRole === "2" || userRole.includes("kanwil");

    let filterKanwil: string | null = null;

    if (isDitpa) {
      // Allow optional kdkanwil query param for dropdown filtering
      filterKanwil = kdkanwil ? String(kdkanwil).trim() : null;
      logger.info(`[KKP-DitPA] Direktorat PA user: ${user.username}, optional kdkanwil filter=${filterKanwil}`);
    } else if (isKanwil) {
      filterKanwil = String(user.kdkanwil || "").trim() || null;
      logger.info(`[KKP-DitPA] Kanwil user detected: ${user.username}, forcing kdkanwil=${filterKanwil}`);
    }

    const schema = `monev${tahun}`;

    const triwulanFilterMon = triwulan ? `AND a.triwulan = :triwulan` : "";
    const kanwilFilterMon = filterKanwil ? `AND (TRIM(a.kdkanwil) = :kdkanwil OR TRIM(LEADING '0' FROM a.kdkanwil) = TRIM(LEADING '0' FROM :kdkanwil))` : "";

    const sql = `
      SELECT
        a.kdkanwil,
        MAX(a.nmkanwil) as nmkanwil,
        COUNT(DISTINCT a.kdkppn) as jumlah_kppn,
        COUNT(DISTINCT a.kdsatker) as jumlah_satker_up_kkp,
        COUNT(DISTINCT CASE WHEN s.nilai_trans_sp2d > 0 THEN a.kdsatker END) as jumlah_satker_transaksi,
        SUM(COALESCE(s.nilai_trans_sp2d, 0)) as nilai_transaksi
      FROM "${schema}"."monitoring_kkp_${tahun}" a
      LEFT JOIN (
        SELECT
          TRIM(c."KDSATKER") AS kdsatker,
          SUM(c."RUPIAH") AS nilai_trans_sp2d
        FROM "${schema}"."pa_realisasi_${tahun}" c
        WHERE c."JENSPM" ILIKE '%KKP%'
          AND EXTRACT(YEAR FROM c."TGSP2D") = ${tahun}
          ${triwulan ? `AND EXTRACT(QUARTER FROM c."TGSP2D") = :triwulan` : ""}
        GROUP BY
          TRIM(c."KDSATKER")
      ) s ON TRIM(a.kdsatker) = s.kdsatker
      WHERE 1=1
      ${triwulanFilterMon}
      ${kanwilFilterMon}
      GROUP BY
        a.kdkanwil
      ORDER BY
        a.kdkanwil;
    `;

    const replacements: any = { triwulan };
    if (filterKanwil) replacements.kdkanwil = filterKanwil;

    const data = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    logger.info(`[KKP-DitPA] getKkpMonitoringKanwil returned ${data.length} rows for user=${user.username}`);

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error: any) {
    logger.error("Error in getKkpMonitoringKanwil:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};
