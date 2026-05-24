import { Request, Response } from "express";
import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import logger from "../../../config/logger.js";
import { cache } from "../../../services/infrastructure/cache/cache.js";
import { generateCacheKey } from "../../../utils/cacheHelpers.js";

import { aggregateKkpDashboardData } from "../utils/dashboard-aggregator.js";

/**
 * Shared helper to fetch KKP base data (raw rows) with RBAC
 */
export const fetchKkpBaseData = async (req: Request, options: { paginate?: boolean } = {}) => {
  const { tahun = "2026", triwulan, kdkppn, kdkanwil, page, limit } = req.query as {
    tahun?: string;
    triwulan?: string;
    kdkppn?: string;
    kdkanwil?: string;
    page?: string;
    limit?: string;
  };
  const user = (req as any).user;

  // RBAC: Robust role detection
  const userRole = String(user.role || "").toLowerCase();
  const isKppn = userRole === "kppn" || userRole === "3";
  const isKanwil =
    userRole === "kanwil_djpb" ||
    userRole === "kanwil" ||
    userRole === "2" ||
    userRole.includes("kanwil");

  const invalidValues = ["all", "undefined", "null", ""];
  let filterKppn = kdkppn && !invalidValues.includes(String(kdkppn).trim().toLowerCase()) ? String(kdkppn).trim() : null;
  let filterKanwil = kdkanwil && !invalidValues.includes(String(kdkanwil).trim().toLowerCase()) ? String(kdkanwil).trim() : null;

  if (isKppn) {
    if (!kdkppn || invalidValues.includes(String(kdkppn).trim().toLowerCase())) {
      filterKppn = null;
      filterKanwil = null;
    } else {
      filterKppn = String(user.kdkppn || "").trim() || null;
      filterKanwil = null;
      if (!filterKppn) throw new Error("User account configuration error: kdkppn is not set.");
    }
  } else if (isKanwil) {
    if (!kdkanwil || invalidValues.includes(String(kdkanwil).trim().toLowerCase())) {
      filterKanwil = null;
      filterKppn = null;
    } else {
      filterKanwil = String(user.kdkanwil || "").trim() || null;
      if (kdkppn && !invalidValues.includes(String(kdkppn).trim().toLowerCase())) {
        filterKppn = String(kdkppn).trim();
      } else {
        filterKppn = null;
      }
    }
  }

  const schema = `monev${tahun}`;
  const buildSargableFilter = (column: string, paramName: string) => {
    return `AND (${column} = :${paramName} OR ${column} = :${paramName}_unpadded OR ${column} = :${paramName}_padded)`;
  };

  const triwulanFilterMon = triwulan ? `AND a.triwulan <= :triwulan` : "";
  const triwulanFilterRek = triwulan ? `AND b.triwulan <= :triwulan` : "";
  const triwulanFilterTag = triwulan ? `AND t.triwulan <= :triwulan` : "";

  const kppnFilterMon = filterKppn ? buildSargableFilter("a.kdkppn", "kdkppn") : "";
  const kppnFilterRek = filterKppn ? buildSargableFilter("b.kdkppn", "kdkppn") : "";
  const kppnFilterTag = filterKppn ? buildSargableFilter("t.kdkppn", "kdkppn") : "";

  const kanwilFilterMon = filterKanwil ? buildSargableFilter("a.kdkanwil", "kdkanwil") : "";
  const kanwilFilterRek = filterKanwil ? buildSargableFilter("b.kdkanwil", "kdkanwil") : "";
  const kanwilFilterTag = filterKanwil ? buildSargableFilter("t.kdkanwil", "kdkanwil") : "";

  // Pagination parameters
  const isPaging = options.paginate && page && limit;
  const pageNum = parseInt(page || "1");
  const limitNum = parseInt(limit || "10");
  const offset = (pageNum - 1) * limitNum;

  const sql = `
    WITH base_rekap AS (
      SELECT TRIM(b.kdsatker) as kdsatker_clean, b.*
      FROM rekap_kkp_${tahun} b
      WHERE b.nilai_up_kkp > 0
      ${kppnFilterRek}
      ${kanwilFilterRek}
      ${triwulanFilterRek}
    ),
    rekap_agg AS (
      SELECT
        kdsatker_clean as kdsatker, MAX(kddept) as kddept, MAX(nmsatker) as nmsatker,
        MAX(kdkppn) as kdkppn, MAX(nmkppn) as nmkppn, MAX(kdkanwil) as kdkanwil,
        MAX(COALESCE(nmlokasi, nmkanwil)) as nmlokasi, MAX(nilai_up_kkp) AS nilai_up_kkp,
        MAX(nilai_total_up) AS nilai_total_up, MAX(nilai_gup_kkp) AS nilai_gup_kkp
      FROM base_rekap
      GROUP BY kdsatker_clean
    ),
    monitoring_agg AS (
      SELECT
        TRIM(a.kdsatker) as kdsatker, SUM(COALESCE(a.total_transaksi, 0)) AS total_trans,
        MAX(a.bank_penerbit) as bank_penerbit, MAX(a.jenis_kkp) as jenis_kkp
      FROM monitoring_kkp_${tahun} a
      WHERE a.kdsatker IN (SELECT kdsatker_clean FROM base_rekap)
      ${triwulanFilterMon}
      GROUP BY TRIM(a.kdsatker)
    ),
    kartu_agg AS (
      SELECT
        TRIM(dk.kdsatker) AS kdsatker, COUNT(DISTINCT dk.no_kartu) AS jumlah_kartu,
        COUNT(DISTINCT CASE WHEN dk.jns_kkp_belanja = 'Belanja Barang Operasional atau Belanja Modal' THEN dk.no_kartu END) AS jml_kartu_opr,
        SUM(CASE WHEN dk.jns_kkp_belanja = 'Belanja Barang Operasional atau Belanja Modal' THEN COALESCE(dk.nilai_limit, 0) ELSE 0 END) AS limit_opr,
        COUNT(DISTINCT CASE WHEN dk.jns_kkp_belanja = 'Perjalanan Dinas' THEN dk.no_kartu END) AS jml_kartu_pd,
        SUM(CASE WHEN dk.jns_kkp_belanja = 'Perjalanan Dinas' THEN COALESCE(dk.nilai_limit, 0) ELSE 0 END) AS limit_pd
      FROM data_kartu_kkp_${tahun} dk
      WHERE dk.tahun = :tahun AND dk.kdsatker IN (SELECT kdsatker_clean FROM base_rekap)
      GROUP BY TRIM(dk.kdsatker)
    ),
    sp2d_agg AS (
      SELECT
        TRIM(c.kdsatker) AS kdsatker, SUM(c.nilai_akun) AS nilai_trans_sp2d,
        STRING_AGG(DISTINCT c.no_sp2d, ', ') AS nomor_sp2d_list,
        STRING_AGG(DISTINCT TO_CHAR(c.tg_sp2d, 'DD-MM-YYYY'), ', ') AS tanggal_sp2d_list,
        STRING_AGG(DISTINCT c.nmakun, ', ') AS jenis_belanja_list
      FROM transaksi_kkp_${tahun} c
      WHERE c.kdsatker IN (SELECT kdsatker_clean FROM base_rekap)
      ${triwulan ? `AND c.triwulan <= :triwulan` : ""}
      GROUP BY TRIM(c.kdsatker)
    ),
    tagihan_agg AS (
      SELECT TRIM(t.kdsatker) AS kdsatker, SUM(t.nilai_tagihan) AS nilai_tagihan
      FROM tagihan_kkp_${tahun} t
      WHERE t.kdsatker IN (SELECT kdsatker_clean FROM base_rekap)
      ${triwulanFilterTag}
      GROUP BY TRIM(t.kdsatker)
    ),
    persetujuan_agg AS (
      SELECT TRIM(p.kdsatker) as kdsatker, MAX(p.no_surat) as no_surat, MAX(p.tg_surat) as tg_surat
      FROM persetujuan_kkp_${tahun} p
      WHERE p.kdsatker IN (SELECT kdsatker_clean FROM base_rekap)
      GROUP BY TRIM(p.kdsatker)
    ),
    bank_agg AS (
      SELECT TRIM(b.kdsatker) as kdsatker, MAX(b.nmbank) as bank_penerbit
      FROM monitoring_bank_kkp_${tahun} b
      WHERE b.kdsatker IN (SELECT kdsatker_clean FROM base_rekap)
      GROUP BY TRIM(b.kdsatker)
    ),
    kendala_agg AS (
      SELECT
        TRIM(k.kdsatker) as kdsatker, MAX(k.kategori_kendala) as kategori_kendala,
        MAX(k.detil_kendala) as detil_kendala, MAX(k.detil_masukan_kendala) as detil_masukan_kendala
      FROM monev_kkp_kendala k
      WHERE k.tahun = :tahun_kendala AND k.triwulan = :triwulan_kendala
      AND k.kdsatker IN (SELECT kdsatker_clean FROM base_rekap)
      GROUP BY TRIM(k.kdsatker)
    ),
    satker_info_agg AS (
      SELECT
        TRIM(sat.kdsatker) as kdsatker, MAX(sat.nomor_pks) as nomor_pks,
        MAX(sat.tanggal_pks) as tanggal_pks, MAX(sat.tanggal_ctk_tagihan) as tanggal_ctk_tagihan,
        MAX(sat.tanggal_jth_tempo) as tanggal_jth_tempo
      FROM monev_kkp_satker sat
      WHERE sat.tahun = :tahun_kendala
      AND sat.kdsatker IN (SELECT kdsatker_clean FROM base_rekap)
      GROUP BY TRIM(sat.kdsatker)
    )
    SELECT
      r.kddept, r.kdsatker, r.nmsatker, r.kdkppn, r.nmkppn, r.kdkanwil, r.nmlokasi,
      COALESCE(b.bank_penerbit, m.bank_penerbit) as bank_penerbit, m.jenis_kkp,
      COALESCE(dk.jumlah_kartu, 0) AS jumlah_kartu, COALESCE(dk.jml_kartu_opr, 0) AS jml_kartu_opr,
      COALESCE(dk.limit_opr, 0) AS limit_opr, COALESCE(dk.jml_kartu_pd, 0) AS jml_kartu_pd,
      COALESCE(dk.limit_pd, 0) AS limit_pd, r.nilai_up_kkp,
      ROUND(COALESCE(r.nilai_up_kkp, 0) * 100.0 / NULLIF(COALESCE(r.nilai_total_up, 0), 0), 2) AS porsi_up_kkp_dari_total_up,
      COALESCE(m.total_trans, 0) as total_trans, r.nilai_gup_kkp,
      COALESCE(s.nilai_trans_sp2d, 0) AS nilai_trans_sp2d, COALESCE(s.nomor_sp2d_list, '') AS nomor_sp2d_list,
      COALESCE(s.tanggal_sp2d_list, '') AS tanggal_sp2d_list, COALESCE(s.jenis_belanja_list, '') AS jenis_belanja_list,
      COALESCE(tg.nilai_tagihan, 0) AS nilai_tagihan, COALESCE(k.kategori_kendala, '') as kendala,
      COALESCE(k.detil_kendala, '') as detil_kendala, COALESCE(k.detil_masukan_kendala, '') as detil_masukan_kendala,
      sat.nomor_pks, sat.tanggal_pks, sat.tanggal_ctk_tagihan, sat.tanggal_jth_tempo,
      p.no_surat AS nomor_surat_up, p.tg_surat AS tanggal_surat_up
      ${
        isPaging
          ? `,
      COUNT(*) OVER() AS total_rows,
      SUM(r.nilai_up_kkp) OVER() AS total_up_kkp,
      SUM(COALESCE(dk.jumlah_kartu, 0)) OVER() AS total_jumlah_kartu,
      SUM(COALESCE(tg.nilai_tagihan, 0)) OVER() AS total_nilai_tagihan,
      SUM(COALESCE(s.nilai_trans_sp2d, 0)) OVER() AS total_nilai_transaksi`
          : ""
      }
    FROM rekap_agg r
    LEFT JOIN monitoring_agg m ON r.kdsatker = m.kdsatker
    LEFT JOIN kartu_agg dk ON r.kdsatker = dk.kdsatker
    LEFT JOIN sp2d_agg s ON r.kdsatker = s.kdsatker
    LEFT JOIN tagihan_agg tg ON r.kdsatker = tg.kdsatker
    LEFT JOIN kendala_agg k ON r.kdsatker = k.kdsatker
    LEFT JOIN bank_agg b ON r.kdsatker = b.kdsatker
    LEFT JOIN persetujuan_agg p ON r.kdsatker = p.kdsatker
    LEFT JOIN satker_info_agg sat ON r.kdsatker = sat.kdsatker
    ORDER BY r.kdkppn, r.kdsatker
    ${isPaging ? `LIMIT :limitNum OFFSET :offset` : ""};
  `;

  const replacements: any = {
    tahun_kendala: String(tahun).padStart(4, "0"),
    triwulan_kendala: String(triwulan || "1").charAt(0),
    tahun: String(tahun),
  };

  if (triwulan) replacements.triwulan = triwulan;
  if (filterKppn) {
    replacements.kdkppn = filterKppn;
    replacements.kdkppn_unpadded = filterKppn.replace(/^0+/, "");
    replacements.kdkppn_padded = filterKppn.padStart(3, "0");
  }
  if (filterKanwil) {
    replacements.kdkanwil = filterKanwil;
    replacements.kdkanwil_unpadded = filterKanwil.replace(/^0+/, "");
    replacements.kdkanwil_padded = filterKanwil.padStart(2, "0");
  }

  if (isPaging) {
    replacements.limitNum = limitNum;
    replacements.offset = offset;
  }

  const data = await sequelizeMonev.query(sql, {
    type: QueryTypes.SELECT,
    replacements,
  });

  return { data, username: user.username, filterKanwil, filterKppn };
};

/**
 * Get KKP data for KPPN/Satker level (Real-time monitoring)
 */
export const getKkpKppn = async (req: Request, res: Response) => {
  try {
    const { data, username, filterKanwil, filterKppn } = await fetchKkpBaseData(req, {
      paginate: true,
    });

    const totalRows = data.length > 0 ? parseInt((data[0] as any).total_rows || "0") : 0;
    const totals =
      data.length > 0
        ? {
            upKkpPerBulan: Number((data[0] as any).total_up_kkp || 0),
            jumlahKartu: Number((data[0] as any).total_jumlah_kartu || 0),
            nilaiTagihan: Number((data[0] as any).total_nilai_tagihan || 0),
            nilaiTransaksi: Number((data[0] as any).total_nilai_transaksi || 0),
          }
        : {
            upKkpPerBulan: 0,
            jumlahKartu: 0,
            nilaiTagihan: 0,
            nilaiTransaksi: 0,
          };

    logger.info(
      `[KKP-Mon] getKkpKppn returned ${data.length}/${totalRows} rows for user=${username}, filterKanwil=${filterKanwil}, filterKppn=${filterKppn}`,
    );

    return res.status(200).json({
      success: true,
      data,
      total: totalRows,
      totals,
    });
  } catch (error: any) {
    logger.error("Error in getKkpKppn:", error);
    return res.status(error.message.includes("configuration") ? 403 : 500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

/**
 * Get KKP aggregated data for Dashboard (Cached by middleware)
 */
export const getKkpDashboard = async (req: Request, res: Response) => {
  try {
    const { data, username } = await fetchKkpBaseData(req);

    logger.info(`[KKP-Dashboard] Aggregating ${data.length} rows for user=${username}`);

    const aggregated = aggregateKkpDashboardData(data);

    return res.status(200).json({
      success: true,
      data: aggregated,
    });
  } catch (error: any) {
    logger.error("Error in getKkpDashboard:", error);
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
    const { tahun = "2026", triwulan, kdkanwil, kdkppn } = req.query as any;
    const user = (req as any).user;

    // RBAC: Robust role detection
    const userRole = String(user.role || "").toLowerCase();
    const isKppn = userRole === "kppn" || userRole === "3";
    const isKanwil =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");

    let filterKanwil = kdkanwil ? String(kdkanwil).trim() : null;
    let filterKppn = kdkppn ? String(kdkppn).trim() : null;

    // Debug: log user context before RBAC override
    logger.info(
      `[KKP-Mon-RBAC-DEBUG] getKkpMonitoringKppn called by user=${user.username}, role=${user.role}, isKanwil=${isKanwil}, isKppn=${isKppn}, user.kdkanwil=${user.kdkanwil}, query.kdkanwil=${kdkanwil}`,
    );

    if (isKppn) {
      filterKppn = String(user.kdkppn || "").trim() || null;
      filterKanwil = null;
      logger.info(
        `[KKP-Mon-RBAC] KPPN user detected: ${user.username}, forcing kdkppn=${filterKppn}`,
      );

      // Defensive check: KPPN user must have kdkppn set
      if (!filterKppn) {
        logger.error(
          `[KKP-Mon-RBAC-ERROR] KPPN user ${user.username} has NULL/empty kdkppn field! This would show all data across kanwils.`,
        );
        return res.status(403).json({
          success: false,
          message:
            "User account configuration error: kdkppn is not set. Please contact administrator.",
        });
      }
    } else if (isKanwil) {
      filterKanwil = String(user.kdkanwil || "").trim() || null;
      logger.info(
        `[KKP-Mon-RBAC] Kanwil user detected: ${user.username}, forcing kdkanwil=${filterKanwil}`,
      );
    }

    logger.info(
      `[KKP-Mon-RBAC-DEBUG] Final filters: filterKanwil=${filterKanwil}, filterKppn=${filterKppn}`,
    );

    const schema = `monev${tahun}`;

    const kdkanwil_unpadded = filterKanwil ? filterKanwil.replace(/^0+/, "") : null;
    const kdkanwil_padded = filterKanwil ? filterKanwil.padStart(2, "0") : null;
    const kdkppn_unpadded = filterKppn ? filterKppn.replace(/^0+/, "") : null;
    const kdkppn_padded = filterKppn ? filterKppn.padStart(3, "0") : null;

    const kanwilFilterRek = filterKanwil ? `AND (b.kdkanwil = :kdkanwil OR b.kdkanwil = :kdkanwil_unpadded OR b.kdkanwil = :kdkanwil_padded)` : "";
    const kppnFilterRek = filterKppn ? `AND (b.kdkppn = :kdkppn OR b.kdkppn = :kdkppn_unpadded OR b.kdkppn = :kdkppn_padded)` : "";

    const sql = `
      WITH monitoring_agg AS (
        SELECT
          TRIM(b.kdsatker) as kdsatker,
          MAX(TRIM(b.kdkppn)) as kdkppn,
          MAX(b.nmkppn) as nmkppn,
          MAX(TRIM(b.kdkanwil)) as kdkanwil
        FROM rekap_kkp_${tahun} b
        WHERE b.nilai_up_kkp > 0
        ${triwulan ? `AND b.triwulan <= :triwulan` : ""}
        ${kanwilFilterRek}
        ${kppnFilterRek}
        GROUP BY TRIM(b.kdsatker)
      ),
      sp2d_agg AS (
        SELECT
          TRIM(c.kdsatker) AS kdsatker,
          SUM(c.nilai_akun) AS nilai_trans_sp2d
        FROM transaksi_kkp_${tahun} c
        WHERE 1=1
          ${triwulan ? `AND c.triwulan <= :triwulan` : ""}
        GROUP BY TRIM(c.kdsatker)
      ),
      status_kppn_agg AS (
        SELECT
          LTRIM(TRIM(mk.kdkppn), '0') as kdkppn,
          MAX(mk.sts_kirim_kppn) as sts_kirim_kppn,
          MAX(mk.tgkirim_kppn) as tgkirim_kppn
        FROM monev_kkp mk
        WHERE mk.tahun = :tahun_status
          ${triwulan ? `AND mk.triwulan = :triwulan_status` : ""}
        GROUP BY LTRIM(TRIM(mk.kdkppn), '0')
      )
      SELECT
        a.kdkppn,
        MAX(a.kdkanwil) as kdkanwil,
        MAX(a.nmkppn) as nmkppn,
        COUNT(DISTINCT a.kdsatker) as jumlah_satker_up_kkp,
        COUNT(DISTINCT CASE WHEN s.nilai_trans_sp2d > 0 THEN a.kdsatker END) as jumlah_satker_transaksi,
        SUM(COALESCE(s.nilai_trans_sp2d, 0)) as nilai_transaksi,
        MAX(mk.sts_kirim_kppn) as sts_kirim_kppn,
        MAX(mk.tgkirim_kppn) as tgkirim_kppn
      FROM monitoring_agg a
      LEFT JOIN sp2d_agg s ON a.kdsatker = s.kdsatker
      LEFT JOIN status_kppn_agg mk ON LTRIM(a.kdkppn, '0') = mk.kdkppn
      GROUP BY a.kdkppn
      ORDER BY a.kdkppn;
    `;

    const replacements: any = { 
      triwulan, 
      tahun_status: String(tahun).padStart(4, "0"),
      triwulan_status: triwulan ? String(triwulan).charAt(0) : null
    };
    if (filterKanwil) {
      replacements.kdkanwil = filterKanwil;
      replacements.kdkanwil_unpadded = kdkanwil_unpadded;
      replacements.kdkanwil_padded = kdkanwil_padded;
    }
    if (filterKppn) {
      replacements.kdkppn = filterKppn;
      replacements.kdkppn_unpadded = kdkppn_unpadded;
      replacements.kdkppn_padded = kdkppn_padded;
    }

    const data = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    logger.info(
      `[KKP-Mon-RBAC-DEBUG] getKkpMonitoringKppn returned ${data.length} rows for user=${user.username}, filterKanwil=${filterKanwil}, filterKppn=${filterKppn}`,
    );
    if (data.length > 0) {
      const sample = (data as any[])
        .slice(0, 3)
        .map((r: any) => r.kdkppn)
        .join(", ");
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
    const isKanwil =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");

    let filterKanwil: string | null = null;

    if (isDitpa) {
      // Allow optional kdkanwil query param for dropdown filtering
      filterKanwil = kdkanwil ? String(kdkanwil).trim() : null;
      logger.info(
        `[KKP-DitPA] Direktorat PA user: ${user.username}, optional kdkanwil filter=${filterKanwil}`,
      );
    } else if (isKanwil) {
      filterKanwil = String(user.kdkanwil || "").trim() || null;
      logger.info(
        `[KKP-DitPA] Kanwil user detected: ${user.username}, forcing kdkanwil=${filterKanwil}`,
      );
    }

    const schema = `monev${tahun}`;

    const kdkanwil_unpadded = filterKanwil ? filterKanwil.replace(/^0+/, "") : null;
    const kdkanwil_padded = filterKanwil ? filterKanwil.padStart(2, "0") : null;

    const kanwilFilterRek = filterKanwil ? `AND (b.kdkanwil = :kdkanwil OR b.kdkanwil = :kdkanwil_unpadded OR b.kdkanwil = :kdkanwil_padded)` : "";

    const sql = `
      WITH monitoring_agg AS (
        SELECT
          TRIM(b.kdsatker) as kdsatker,
          MAX(TRIM(b.kdkanwil)) as kdkanwil,
          MAX(COALESCE(b.nmlokasi, b.nmkanwil)) as nmlokasi,
          MAX(TRIM(b.kdkppn)) as kdkppn
        FROM rekap_kkp_${tahun} b
        WHERE b.nilai_up_kkp > 0
        ${triwulan ? `AND b.triwulan <= :triwulan` : ""}
        ${kanwilFilterRek}
        GROUP BY TRIM(b.kdsatker)
      ),
      sp2d_agg AS (
        SELECT
          TRIM(c.kdsatker) AS kdsatker,
          SUM(c.nilai_akun) AS nilai_trans_sp2d
        FROM transaksi_kkp_${tahun} c
        WHERE 1=1
          ${triwulan ? `AND c.triwulan <= :triwulan` : ""}
        GROUP BY TRIM(c.kdsatker)
      ),
      status_kanwil_agg AS (
        SELECT
          LTRIM(TRIM(mk.kdkanwil), '0') as kdkanwil,
          MAX(mk.sts_kirim_kanwil) as sts_kirim_kanwil,
          MAX(mk.tgkirim_kanwil) as tgkirim_kanwil
        FROM monev_kkp mk
        WHERE mk.tahun = :tahun_status
          ${triwulan ? `AND mk.triwulan = :triwulan_status` : ""}
        GROUP BY LTRIM(TRIM(mk.kdkanwil), '0')
      )
      SELECT
        a.kdkanwil,
        MAX(a.nmlokasi) as nmlokasi,
        COUNT(DISTINCT a.kdkppn) as jumlah_kppn,
        COUNT(DISTINCT a.kdsatker) as jumlah_satker_up_kkp,
        COUNT(DISTINCT CASE WHEN s.nilai_trans_sp2d > 0 THEN a.kdsatker END) as jumlah_satker_transaksi,
        SUM(COALESCE(s.nilai_trans_sp2d, 0)) as nilai_transaksi,
        MAX(mk.sts_kirim_kanwil) as sts_kirim_kanwil,
        MAX(mk.tgkirim_kanwil) as tgkirim_kanwil
      FROM monitoring_agg a
      LEFT JOIN sp2d_agg s ON a.kdsatker = s.kdsatker
      LEFT JOIN status_kanwil_agg mk ON LTRIM(a.kdkanwil, '0') = mk.kdkanwil
      GROUP BY a.kdkanwil
      ORDER BY a.kdkanwil;
    `;

    const replacements: any = { 
      triwulan, 
      tahun_status: String(tahun).padStart(4, "0"),
      triwulan_status: triwulan ? String(triwulan).charAt(0) : null
    };
    if (filterKanwil) {
      replacements.kdkanwil = filterKanwil;
      replacements.kdkanwil_unpadded = kdkanwil_unpadded;
      replacements.kdkanwil_padded = kdkanwil_padded;
    }

    const data = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    logger.info(
      `[KKP-DitPA] getKkpMonitoringKanwil returned ${data.length} rows for user=${user.username}`,
    );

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

/**
 * Get reference KPPN list for Kanwil page dropdown
 * Returns all KPPNs under the authenticated Kanwil user's jurisdiction
 */
export const getKkpRefKppn = async (req: Request, res: Response): Promise<Response> => {
  try {
    const user = (req as any).user || {};
    const { kdkanwil, tahun = "2026" } = req.query as any;
    
    const userRole = String(user.role || "").toLowerCase();
    const isKppnUser = userRole === "kppn" || userRole === "3";
    const isKanwilUser =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");

    const effectiveKdkppn = isKppnUser ? String(user.kdkppn || "").trim() : "";
    const effectiveKdkanwil = isKanwilUser
      ? String(user.kdkanwil || "").trim()
      : kdkanwil && kdkanwil !== "all"
        ? String(kdkanwil).trim()
        : "";

    logger.info(
      `[KKP-RefKPPN] User=${user.username}, Role=${userRole}, isKanwil=${isKanwilUser}, isKppn=${isKppnUser}, effectiveKdkanwil=${effectiveKdkanwil}, effectiveKdkppn=${effectiveKdkppn}`,
    );

    if (isKppnUser && !effectiveKdkppn) {
      return res.status(403).json({
        success: false,
        message: "User account configuration error: kdkppn is not set.",
      });
    }

    if (isKanwilUser && !effectiveKdkanwil) {
      return res.status(403).json({
        success: false,
        message: "User account configuration error: kdkanwil is not set.",
      });
    }

    const whereParts: string[] = [`TRIM(a.kdkppn) <> ''`];
    const replacements: Record<string, any> = { tahun };

    if (effectiveKdkppn) {
      whereParts.push("(TRIM(a.kdkppn) = :kdkppn OR TRIM(LEADING '0' FROM a.kdkppn) = TRIM(LEADING '0' FROM :kdkppn))");
      replacements.kdkppn = effectiveKdkppn;
    }
    
    if (effectiveKdkanwil) {
      whereParts.push("(TRIM(a.kdkanwil) = :kdkanwil OR TRIM(LEADING '0' FROM a.kdkanwil) = TRIM(LEADING '0' FROM :kdkanwil))");
      replacements.kdkanwil = effectiveKdkanwil;
    }

    const whereSql = `WHERE ${whereParts.join(" AND ")}`;

    const schema = `monev${tahun}`;
    const sql = `
      SELECT DISTINCT
        TRIM(a.kdkppn) AS kdkppn,
        TRIM(a.nmkppn) AS nmkppn
      FROM "${schema}"."rekap_kkp_${tahun}" a
      ${whereSql.replace(/a\.kdkppn/g, 'TRIM(a.kdkppn)').replace(/a\.kdkanwil/g, 'TRIM(a.kdkanwil)')}
        AND a.nilai_up_kkp > 0
      ORDER BY TRIM(a.kdkppn)
    `;

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    logger.info(`[KKP-RefKPPN] Returning ${rows.length} KPPNs for kdkanwil=${effectiveKdkanwil}`);

    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching KKP KPPN reference: ${error.message}`, {
      stack: error.stack,
    });
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

/**
 * Get KKP Kanwil reference list
 */
export const getKkpRefKanwil = async (req: Request, res: Response): Promise<Response> => {
  try {
    const user = (req as any).user || {};
    const { tahun } = req.query as any;
    const selectedYear = tahun || "2026";
    const userRole = String(user.role || "").toLowerCase();
    const isKanwilUser =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");

    const effectiveKdkanwil = isKanwilUser ? String(user.kdkanwil || "").trim() : "";

    const whereParts: string[] = [`TRIM(a.kdkanwil) <> ''`];
    const replacements: Record<string, any> = {};

    if (effectiveKdkanwil) {
      whereParts.push("TRIM(a.kdkanwil) = :kdkanwil");
      replacements.kdkanwil = effectiveKdkanwil;
    }

    const whereSql = `WHERE ${whereParts.join(" AND ")}`;

    const sql = `
      SELECT DISTINCT
        TRIM(a.kdkanwil) AS kdkanwil,
        TRIM(COALESCE(a.nmlokasi, a.nmkanwil)) AS nmlokasi
      FROM rekap_kkp_${selectedYear} a
      ${whereSql.replace(/a\.kdkanwil/g, 'TRIM(a.kdkanwil)')}
        AND a.nilai_up_kkp > 0
      ORDER BY TRIM(a.kdkanwil)
    `;

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching KKP Kanwil reference: ${error.message}`, {
      stack: error.stack,
    });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get raw tagihan KKP rows for a single satker (drill-down)
 */
export const getTagihanKkp = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan, kdsatker } = req.query as any;

    if (!kdsatker) {
      return res.status(400).json({ success: false, message: "kdsatker is required" });
    }

    const schema = `monev${tahun}`;
    const triwulanNum = String(triwulan || "1").charAt(0);

    const sql = `
      SELECT
        tahun,
        bulan,
        triwulan,
        kdsatker,
        nmsatker,
        kddept,
        nmdept,
        kdkppn,
        nmkppn,
        kdkanwil,
        nmkanwil,
        nmbank,
        no_kartu,
        nilai_tagihan
      FROM "${schema}"."tagihan_kkp_${tahun}"
      WHERE TRIM(kdsatker) = :kdsatker
        AND triwulan <= :triwulan
      ORDER BY bulan, no_kartu
    `;

    const data = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: {
        kdsatker: String(kdsatker).trim(),
        triwulan: triwulanNum,
      },
    });

    return res.status(200).json({ success: true, data });
  } catch (error: any) {
    logger.error("Error in getTagihanKkp:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

/**
 * Get detailed KKP transaction list for Direktorat PA level
 * Nationwide data with Kanwil/KPPN info
 */
export const getKkpDataTransaksi = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan, kdkanwil, kdkppn, page = 1, limit = 10 } = req.query as any;
    
    const schema = `monev${tahun}`;
    const triwulanNum = triwulan ? String(triwulan).charAt(0) : null;
    const pageNum = parseInt(page) || 1;
    const limitNum = parseInt(limit) || 10;
    const offset = (pageNum - 1) * limitNum;

    // Build sargable filters for rekap_kkp (eligible satkers CTE)
    let kanwilFilterRek = "";
    let kppnFilterRek = "";
    const replacements: any = { tahun, limit: limitNum, offset };

    const invalidValues = ["all", "undefined", "null", ""];

    if (kdkanwil && !invalidValues.includes(String(kdkanwil).trim().toLowerCase())) {
      kanwilFilterRek = "AND (b.kdkanwil = :kdkanwil OR b.kdkanwil = :kdkanwil_unpadded OR b.kdkanwil = :kdkanwil_padded)";
      replacements.kdkanwil = kdkanwil;
      replacements.kdkanwil_unpadded = String(kdkanwil).replace(/^0+/, "");
      replacements.kdkanwil_padded = String(kdkanwil).padStart(2, "0");
    }

    if (kdkppn && !invalidValues.includes(String(kdkppn).trim().toLowerCase())) {
      kppnFilterRek = "AND (b.kdkppn = :kdkppn OR b.kdkppn = :kdkppn_unpadded OR b.kdkppn = :kdkppn_padded)";
      replacements.kdkppn = kdkppn;
      replacements.kdkppn_unpadded = String(kdkppn).replace(/^0+/, "");
      replacements.kdkppn_padded = String(kdkppn).padStart(3, "0");
    }

    if (triwulanNum) {
      replacements.triwulan = triwulanNum;
    }

    // CTE to get eligible satkers (same logic as monitoring-kanwil/monitoring-kppn):
    // only satkers with nilai_up_kkp > 0 in rekap_kkp
    const eligibleSatkersCte = `
      eligible_satkers AS (
        SELECT DISTINCT TRIM(b.kdsatker) AS kdsatker
        FROM "${schema}"."rekap_kkp_${tahun}" b
        WHERE b.nilai_up_kkp > 0
        ${triwulanNum ? `AND b.triwulan <= :triwulan` : ""}
        ${kanwilFilterRek}
        ${kppnFilterRek}
      )
    `;

    // Main query combining data and totals via window functions
    // Removed DISTINCT ON to match the raw SUM(nilai_akun) logic in Ringkasan/Monitoring tabs
    const mainSql = `
      WITH ${eligibleSatkersCte},
      rekap_labels AS (
        SELECT DISTINCT ON (TRIM(b.kdsatker))
          TRIM(b.kdsatker) AS kdsatker,
          TRIM(COALESCE(b.nmlokasi, b.nmkanwil)) AS nmlokasi,
          TRIM(b.nmkppn) AS nmkppn
        FROM "${schema}"."rekap_kkp_${tahun}" b
        WHERE b.nilai_up_kkp > 0
        ${triwulanNum ? `AND b.triwulan <= :triwulan` : ""}
        ${kanwilFilterRek}
        ${kppnFilterRek}
      )
      SELECT 
        rl.nmlokasi,
        rl.nmkppn,
        TRIM(t.kdsatker) as kdsatker,
        TRIM(t.nmsatker) as nmsatker,
        t.tg_sp2d,
        TRIM(t.no_sp2d) as no_sp2d,
        t.nilai_akun as nilai_transaksi,
        TRIM(t.jns_kkp_prinsipal) as jns_kkp_prinsipal,
        COALESCE(t.jml_transaksi, 0) as jml_transaksi,
        TRIM(t.kdakun) as kdakun,
        TRIM(t.nmakun) as nmakun,
        t.triwulan,
        COUNT(*) OVER() as total_count,
        SUM(t.nilai_akun) OVER() as global_total_nilai,
        SUM(t.jml_transaksi) OVER() as global_total_jml
      FROM "${schema}"."transaksi_kkp_${tahun}" t
      INNER JOIN eligible_satkers es ON TRIM(t.kdsatker) = es.kdsatker
      LEFT JOIN rekap_labels rl ON TRIM(t.kdsatker) = rl.kdsatker
      WHERE 1=1
        ${triwulanNum ? `AND t.triwulan <= :triwulan` : ""}
      ORDER BY t.tg_sp2d DESC, t.no_sp2d, t.kdakun
      LIMIT :limit OFFSET :offset;
    `;

    const data = await sequelizeMonev.query(mainSql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    const total = data.length > 0 ? parseInt((data[0] as any).total_count || "0") : 0;
    const globalTotalNilai = data.length > 0 ? Number((data[0] as any).global_total_nilai || 0) : 0;
    const globalTotalJml = data.length > 0 ? Number((data[0] as any).global_total_jml || 0) : 0;

    return res.status(200).json({
      success: true,
      data,
      total,
      totals: {
        nilaiTransaksi: globalTotalNilai,
        jmlTransaksi: globalTotalJml,
      },
      page: pageNum,
      limit: limitNum
    });
  } catch (error: any) {
    logger.error("Error in getKkpDataTransaksi:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

/**
 * Get raw transaksi KKP rows for a single satker (drill-down)
 */
export const getTransaksiKkp = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan, kdsatker } = req.query as any;

    if (!kdsatker) {
      return res.status(400).json({ success: false, message: "kdsatker is required" });
    }

    const schema = `monev${tahun}`;
    const triwulanNum = String(triwulan || "1").charAt(0);

    const sql = `
      SELECT
        kddept,
        nmdept,
        kdsatker,
        nmsatker,
        tg_sp2d,
        no_sp2d,
        nilai_sp2d,
        jns_kkp_prinsipal,
        jml_transaksi,
        kdakun,
        nmakun,
        nilai_akun
      FROM "${schema}"."transaksi_kkp_${tahun}"
      WHERE TRIM(kdsatker) = :kdsatker
        AND triwulan <= :triwulan
      ORDER BY tg_sp2d, no_sp2d, kdakun
    `;

    const data = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: {
        kdsatker: String(kdsatker).trim(),
        triwulan: triwulanNum,
      },
    });

    return res.status(200).json({ success: true, data });
  } catch (error: any) {
    logger.error("Error in getTransaksiKkp:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

/**
 * Get kartu KKP detail for a single satker (drill-down)
 */
export const getKartuKkp = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", kdsatker } = req.query as any;

    if (!kdsatker) {
      return res.status(400).json({ success: false, message: "kdsatker is required" });
    }

    const schema = `monev${tahun}`;

    const sql = `
      SELECT DISTINCT
        a.kddept, a.nmdept,
        a.kdsatker, a.nmsatker,
        a.no_kartu,
        COALESCE(b.nmbank, m.bank_penerbit) as bank_penerbit,
        a.jns_kkp_belanja,
        a.jns_kkp_prinsipal,
        a.nilai_limit
      FROM "${schema}"."data_kartu_kkp_${tahun}" a
      LEFT JOIN "${schema}"."monitoring_kkp_${tahun}" m ON a.no_kartu = m.nomor_kartu
      LEFT JOIN "${schema}"."monitoring_bank_kkp_${tahun}" b ON TRIM(a.kdsatker) = TRIM(b.kdsatker)
      WHERE TRIM(a.kdsatker) = :kdsatker
        AND a.tahun = :tahun
      ORDER BY a.no_kartu
    `;

    const data = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: {
        kdsatker: String(kdsatker).trim(),
        tahun: String(tahun),
      },
    });

    return res.status(200).json({ success: true, data });
  } catch (error: any) {
    logger.error("Error in getKartuKkp:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

/**
 * Get KKP Sankey data: jns_kkp_prinsipal → kode_akun flow aggregation
 * Used for the Sankey chart on the dashboard
 */
export const getKkpSankeyData = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan, kdkppn, kdkanwil } = req.query as {
      tahun?: string;
      triwulan?: string;
      kdkppn?: string;
      kdkanwil?: string;
    };
    const user = (req as any).user;

    // RBAC: Robust role detection (same as getKkpKppn)
    const userRole = String(user.role || "").toLowerCase();
    const isKppn = userRole === "kppn" || userRole === "3";
    const isKanwil =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");

    let filterKppn = kdkppn && String(kdkppn).trim() !== "all" ? String(kdkppn).trim() : null;
    let filterKanwil = kdkanwil && String(kdkanwil).trim() !== "all" ? String(kdkanwil).trim() : null;

    if (isKppn) {
      if (kdkppn === "all" || filterKppn === "all") {
        filterKppn = null;
        filterKanwil = null;
      } else {
        filterKppn = String(user.kdkppn || "").trim() || null;
        filterKanwil = null;
        if (!filterKppn) {
          return res.status(403).json({
            success: false,
            message: "User account configuration error: kdkppn is not set.",
          });
        }
      }
    } else if (isKanwil) {
      if (kdkanwil === "all" || filterKanwil === "all") {
        filterKanwil = null;
        filterKppn = null;
      } else {
        filterKanwil = String(user.kdkanwil || "").trim() || null;
        if (kdkppn && String(kdkppn).trim() !== "" && String(kdkppn).trim() !== "all") {
          filterKppn = String(kdkppn).trim();
        } else {
          filterKppn = null;
        }
      }
    }

    const schema = `monev${tahun}`;
    const triwulanFilter = triwulan ? `AND c.triwulan <= :triwulan` : "";

    // Build RBAC filters via JOIN to rekap_kkp to restrict by kdkppn/kdkanwil
    const buildSargableFilter = (column: string, paramName: string) => {
      return `AND (${column} = :${paramName} OR ${column} = :${paramName}_unpadded OR ${column} = :${paramName}_padded)`;
    };

    const kppnFilterRek = filterKppn ? buildSargableFilter("r.kdkppn", "kdkppn") : "";
    const kanwilFilterRek = filterKanwil ? buildSargableFilter("r.kdkanwil", "kdkanwil") : "";

    const sql = `
      WITH eligible_satkers AS (
        SELECT DISTINCT TRIM(b.kdsatker) AS kdsatker
        FROM "${schema}"."rekap_kkp_${tahun}" b
        WHERE b.nilai_up_kkp > 0
        ${triwulan ? `AND b.triwulan <= :triwulan` : ""}
        ${kppnFilterRek.replace(/r\./g, "b.")}
        ${kanwilFilterRek.replace(/r\./g, "b.")}
      )
      SELECT
        COALESCE(NULLIF(TRIM(c.jns_kkp_prinsipal), ''), 'Tidak Diketahui') AS jns_kkp_prinsipal,
        TRIM(c.kdakun) AS kdakun,
        MAX(c.nmakun) AS nmakun,
        COUNT(*) AS jml_transaksi,
        SUM(COALESCE(c.nilai_akun, 0)) AS total_nilai
      FROM "${schema}"."transaksi_kkp_${tahun}" c
      INNER JOIN eligible_satkers es ON TRIM(c.kdsatker) = es.kdsatker
      WHERE 1=1
        ${triwulanFilter}
        AND TRIM(c.kdakun) <> ''
      GROUP BY COALESCE(NULLIF(TRIM(c.jns_kkp_prinsipal), ''), 'Tidak Diketahui'), TRIM(c.kdakun)
      ORDER BY total_nilai DESC
    `;

    const replacements: any = {};
    if (triwulan) replacements.triwulan = triwulan;

    if (filterKppn) {
      replacements.kdkppn = filterKppn;
      replacements.kdkppn_unpadded = filterKppn.replace(/^0+/, "");
      replacements.kdkppn_padded = filterKppn.padStart(3, "0");
    }

    if (filterKanwil) {
      replacements.kdkanwil = filterKanwil;
      replacements.kdkanwil_unpadded = filterKanwil.replace(/^0+/, "");
      replacements.kdkanwil_padded = filterKanwil.padStart(2, "0");
    }

    const data = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    logger.info(
      `[KKP-Sankey] getKkpSankeyData returned ${data.length} rows for user=${user.username}`,
    );

    return res.status(200).json({ success: true, data });
  } catch (error: any) {
    logger.error("Error in getKkpSankeyData:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};
