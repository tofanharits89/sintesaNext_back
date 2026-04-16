import { Request, Response } from "express";
import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import logger from "../../../config/logger.js";

/**
 * Get KKP data for KPPN/Satker level
 */
export const getKkpKppn = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan, kdkppn, kdkanwil } = req.query as any;
    const user = (req as any).user;

    // RBAC: Robust role detection
    const userRole = String(user.role || "").toLowerCase();
    const isKppn = userRole === "kppn" || userRole === "3";
    const isKanwil =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");

    let filterKppn = kdkppn ? String(kdkppn).trim() : null;
    let filterKanwil = kdkanwil ? String(kdkanwil).trim() : null;

    // Debug: log user context before RBAC override
    logger.info(
      `[KKP-RBAC-DEBUG] getKkpKppn called by user=${user.username}, role=${user.role}, userRole=${userRole}, isKppn=${isKppn}, isKanwil=${isKanwil}, user.kdkanwil=${user.kdkanwil}, user.kdkppn=${user.kdkppn}, query.kdkanwil=${kdkanwil}, query.kdkppn=${kdkppn}`,
    );

    if (isKppn) {
      filterKppn = String(user.kdkppn || "").trim() || null;
      filterKanwil = null; // Only filter by KPPN
      logger.info(`[KKP-RBAC] KPPN user detected: ${user.username}, forcing kdkppn=${filterKppn}`);

      // Defensive check: KPPN user must have kdkppn set
      if (!filterKppn) {
        logger.error(
          `[KKP-RBAC-ERROR] KPPN user ${user.username} has NULL/empty kdkppn field! This would show all data across kanwils.`,
        );
        return res.status(403).json({
          success: false,
          message:
            "User account configuration error: kdkppn is not set. Please contact administrator.",
        });
      }
    } else if (isKanwil) {
      filterKanwil = String(user.kdkanwil || "").trim() || null;
      // Allow Kanwil users to filter by specific KPPN if explicitly provided in query
      // This enables drill-down functionality for Kanwil users
      if (kdkppn && String(kdkppn).trim() !== "" && String(kdkppn).trim() !== "all") {
        filterKppn = String(kdkppn).trim();
        logger.info(
          `[KKP-RBAC] Kanwil user ${user.username} filtering by specific KPPN: ${filterKppn}`,
        );
      } else {
        filterKppn = null; // Show all KPPNs under this Kanwil
      }
      logger.info(
        `[KKP-RBAC] Kanwil user detected: ${user.username}, kdkanwil=${filterKanwil}, kdkppn=${filterKppn || "all"}`,
      );
    }

    logger.info(
      `[KKP-RBAC-DEBUG] Final filters: filterKanwil=${filterKanwil}, filterKppn=${filterKppn}`,
    );

    const schema = `monev${tahun}`;

    // Normalize filters in TS to enable SARGable SQL (direct equality instead of TRIM in WHERE)
    const normalizeCode = (code: string | null) => {
      if (!code) return null;
      const trimmed = code.trim();
      return trimmed.startsWith("0") ? trimmed : trimmed.padStart(trimmed.length + (trimmed.length < 3 ? 1 : 0), "0"); 
    };
    
    // For more robust normalization, we'll just pass both padded and unpadded versions if needed, 
    // but usually standardizing to a fixed format is best if DB is consistent.
    // Given the previous buildFilter logic, the DB has mixed formats.
    
    // Optimized SQL helper for filters - use equality on both possible formats to use indexes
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

    const sql = `
      WITH satker_universe AS (
        -- Combine all possible satkers with their available metadata from all sources
        SELECT 
          TRIM(kdsatker) as kdsatker,
          MAX(kddept) as kddept,
          MAX(nmsatker) as nmsatker,
          MAX(kdkppn) as kdkppn,
          MAX(nmkppn) as nmkppn,
          MAX(kdkanwil) as kdkanwil,
          MAX(nmlokasi) as nmlokasi
        FROM (
          -- Part 1: From Monitoring table
          SELECT TRIM(kdsatker) as kdsatker, kddept, nmsatker, kdkppn, nmkppn, kdkanwil, nmlokasi FROM "${schema}"."monitoring_kkp_${tahun}" a
          WHERE 1=1 ${kppnFilterMon} ${kanwilFilterMon} ${triwulanFilterMon}
          
          UNION ALL
          
          -- Part 2: From Rekap table (for satkers that haven't transacted yet but have UP KKP)
          SELECT TRIM(kdsatker) as kdsatker, kddept, nmsatker, kdkppn, nmkppn, kdkanwil, nmkanwil as nmlokasi FROM "${schema}"."rekap_kkp_${tahun}" b
          WHERE 1=1 ${kppnFilterRek} ${kanwilFilterRek} ${triwulanFilterRek}
          
          UNION ALL
          
          -- Part 3: From Persetujuan table (fallback via monev_kkp_satker metadata)
          SELECT TRIM(p.kdsatker) as kdsatker, s.kddept, s.nmsatker, s.kdkppn, s.nmkppn, s.kdkanwil, s.nmkanwil as nmlokasi FROM "${schema}"."persetujuan_kkp_${tahun}" p
          JOIN "laporan_2023"."monev_kkp_satker" s ON TRIM(p.kdsatker) = TRIM(s.kdsatker) AND s.tahun = :tahun_kendala
          WHERE 1=1
          ${filterKppn ? `AND (s.kdkppn = :kdkppn OR s.kdkppn = :kdkppn_unpadded OR s.kdkppn = :kdkppn_padded)` : ""}
          ${filterKanwil ? `AND (s.kdkanwil = :kdkanwil OR s.kdkanwil = :kdkanwil_unpadded OR s.kdkanwil = :kdkanwil_padded)` : ""}
        ) AS metadata_sources
        GROUP BY TRIM(kdsatker)
      ),
      
      monitoring_agg AS (
        SELECT
          TRIM(a.kdsatker) as kdsatker,
          SUM(COALESCE(a.total_transaksi, 0)) AS total_trans,
          MAX(a.bank_penerbit) as bank_penerbit,
          MAX(a.jenis_kkp) as jenis_kkp
        FROM "${schema}"."monitoring_kkp_${tahun}" a
        WHERE 1=1
        ${triwulanFilterMon}
        ${kppnFilterMon}
        ${kanwilFilterMon}
        GROUP BY TRIM(a.kdsatker)
      ),

      monitoring_final AS (
        -- Pre-join only the necessary metadata and monitoring agg
        SELECT 
          u.kdsatker, u.kddept, u.nmsatker, u.kdkppn, u.nmkppn, u.kdkanwil, u.nmlokasi,
          m.bank_penerbit, m.jenis_kkp, COALESCE(m.total_trans, 0) as total_trans
        FROM satker_universe u
        LEFT JOIN monitoring_agg m ON u.kdsatker = m.kdsatker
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
        GROUP BY TRIM(b.kdsatker)
      ),

      kartu_agg AS (
        SELECT
          TRIM(dk.kdsatker) AS kdsatker,
          COUNT(DISTINCT dk.no_kartu) AS jumlah_kartu,
          COUNT(DISTINCT CASE WHEN dk.jns_kkp_belanja = 'Belanja Barang Operasional atau Belanja Modal' THEN dk.no_kartu END) AS jml_kartu_opr,
          SUM(CASE WHEN dk.jns_kkp_belanja = 'Belanja Barang Operasional atau Belanja Modal' THEN COALESCE(dk.nilai_limit, 0) ELSE 0 END) AS limit_opr,
          COUNT(DISTINCT CASE WHEN dk.jns_kkp_belanja = 'Perjalanan Dinas' THEN dk.no_kartu END) AS jml_kartu_pd,
          SUM(CASE WHEN dk.jns_kkp_belanja = 'Perjalanan Dinas' THEN COALESCE(dk.nilai_limit, 0) ELSE 0 END) AS limit_pd
        FROM "${schema}"."data_kartu_kkp_${tahun}" dk
        WHERE dk.tahun = :tahun
        GROUP BY TRIM(dk.kdsatker)
      ),

      sp2d_agg AS (
        SELECT
          TRIM(c.kdsatker) AS kdsatker,
          SUM(c.nilai_akun) AS nilai_trans_sp2d,
          STRING_AGG(DISTINCT c.no_sp2d, ', ') AS nomor_sp2d_list,
          STRING_AGG(DISTINCT TO_CHAR(c.tg_sp2d, 'DD-MM-YYYY'), ', ') AS tanggal_sp2d_list,
          STRING_AGG(DISTINCT c.nmakun, ', ') AS jenis_belanja_list
        FROM "${schema}"."transaksi_kkp_${tahun}" c
        WHERE 1=1 ${triwulan ? `AND c.triwulan <= :triwulan` : ""}
        GROUP BY TRIM(c.kdsatker)
      ),

      tagihan_agg AS (
        SELECT
          TRIM(t.kdsatker) AS kdsatker,
          SUM(t.nilai_tagihan) AS nilai_tagihan
        FROM "${schema}"."tagihan_kkp_${tahun}" t
        WHERE 1=1 ${triwulanFilterTag} ${kppnFilterTag} ${kanwilFilterTag}
        GROUP BY TRIM(t.kdsatker)
      ),

      persetujuan_agg AS (
        SELECT
          TRIM(p.kdsatker) as kdsatker,
          MAX(p.no_surat) as no_surat,
          MAX(p.tg_surat) as tg_surat
        FROM "${schema}"."persetujuan_kkp_${tahun}" p
        GROUP BY TRIM(p.kdsatker)
      ),

      bank_agg AS (
        SELECT TRIM(b.kdsatker) as kdsatker, MAX(b.nmbank) as bank_penerbit
        FROM "${schema}"."monitoring_bank_kkp_${tahun}" b
        GROUP BY TRIM(b.kdsatker)
      ),

      kendala_agg AS (
        SELECT
          TRIM(k.kdsatker) as kdsatker,
          MAX(k.kategori_kendala) as kategori_kendala,
          MAX(k.detil_kendala) as detil_kendala,
          MAX(k.detil_masukan_kendala) as detil_masukan_kendala
        FROM "laporan_2023"."monev_kkp_kendala" k
        WHERE k.tahun = :tahun_kendala AND k.triwulan = :triwulan_kendala
        GROUP BY TRIM(k.kdsatker)
      )

      SELECT
        m.kddept, m.kdsatker, m.nmsatker, m.kdkppn, m.nmkppn, m.kdkanwil, m.nmlokasi,
        COALESCE(b.bank_penerbit, m.bank_penerbit) as bank_penerbit,
        m.jenis_kkp,
        COALESCE(dk.jumlah_kartu, 0) AS jumlah_kartu,
        COALESCE(dk.jml_kartu_opr, 0) AS jml_kartu_opr,
        COALESCE(dk.limit_opr, 0) AS limit_opr,
        COALESCE(dk.jml_kartu_pd, 0) AS jml_kartu_pd,
        COALESCE(dk.limit_pd, 0) AS limit_pd,
        COALESCE(r.nilai_up_kkp, 0) as nilai_up_kkp,
        ROUND(COALESCE(r.nilai_up_kkp, 0) * 100.0 / NULLIF(COALESCE(r.nilai_total_up, 0), 0), 2) AS porsi_up_kkp_dari_total_up,
        m.total_trans,
        COALESCE(r.nilai_gup_kkp, 0) as nilai_gup_kkp,
        COALESCE(s.nilai_trans_sp2d, 0) AS nilai_trans_sp2d,
        COALESCE(s.nomor_sp2d_list, '') AS nomor_sp2d_list,
        COALESCE(s.tanggal_sp2d_list, '') AS tanggal_sp2d_list,
        COALESCE(s.jenis_belanja_list, '') AS jenis_belanja_list,
        COALESCE(tg.nilai_tagihan, 0) AS nilai_tagihan,
        COALESCE(k.kategori_kendala, '') as kendala,
        COALESCE(k.detil_kendala, '') as detil_kendala,
        COALESCE(k.detil_masukan_kendala, '') as detil_masukan_kendala,
        sat.nomor_pks, sat.tanggal_pks, sat.tanggal_ctk_tagihan, sat.tanggal_jth_tempo,
        p.no_surat AS nomor_surat_up, p.tg_surat AS tanggal_surat_up
      FROM monitoring_final m
      JOIN rekap_agg r ON m.kdsatker = r.kdsatker -- JOIN instead of LEFT JOIN since we filter by r.nilai_up_kkp > 0
      LEFT JOIN kartu_agg dk ON m.kdsatker = dk.kdsatker
      LEFT JOIN sp2d_agg s ON m.kdsatker = s.kdsatker
      LEFT JOIN tagihan_agg tg ON m.kdsatker = tg.kdsatker
      LEFT JOIN kendala_agg k ON m.kdsatker = k.kdsatker
      LEFT JOIN bank_agg b ON m.kdsatker = b.kdsatker
      LEFT JOIN persetujuan_agg p ON m.kdsatker = p.kdsatker
      LEFT JOIN "laporan_2023"."monev_kkp_satker" sat 
        ON m.kdsatker = TRIM(sat.kdsatker) AND sat.tahun = :tahun_kendala
      WHERE r.nilai_up_kkp > 0
      ORDER BY m.kdkppn, m.kdsatker;
    `;

    const replacements: any = {
      tahun_kendala: String(tahun).padStart(4, "0"),
      triwulan_kendala: String(triwulan).charAt(0),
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

    const data = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    logger.info(
      `[KKP-RBAC-DEBUG] getKkpKppn returned ${data.length} rows for user=${user.username}, filterKanwil=${filterKanwil}, filterKppn=${filterKppn}`,
    );
    if (data.length > 0) {
      const firstRow = data[0] as any;
      logger.info(
        `[KKP-RBAC-DEBUG] First row kdkanwil=${firstRow.kdkanwil}, kdkppn=${firstRow.kdkppn}`,
      );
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

    const triwulanFilterMon = triwulan ? `AND a.triwulan <= :triwulan` : "";
    const kanwilFilterMon = filterKanwil
      ? `AND (TRIM(a.kdkanwil) = :kdkanwil OR TRIM(LEADING '0' FROM a.kdkanwil) = TRIM(LEADING '0' FROM :kdkanwil))`
      : "";
    const kppnFilterMon = filterKppn
      ? `AND (TRIM(a.kdkppn) = :kdkppn OR TRIM(LEADING '0' FROM a.kdkppn) = TRIM(LEADING '0' FROM :kdkppn))`
      : "";

    const sql = `
      WITH monitoring_agg AS (
        SELECT
          TRIM(a.kdsatker) as kdsatker,
          TRIM(a.kdkppn) as kdkppn,
          MAX(a.nmkppn) as nmkppn,
          MAX(a.kdkanwil) as kdkanwil
        FROM "${schema}"."monitoring_kkp_${tahun}" a
        WHERE 1=1
        ${triwulanFilterMon}
        ${kanwilFilterMon}
        ${kppnFilterMon}
        GROUP BY TRIM(a.kdkppn), TRIM(a.kdsatker)
      ),
      sp2d_agg AS (
        SELECT
          TRIM(c.kdsatker) AS kdsatker,
          TRIM(c.kdkppn) AS kdkppn,
          SUM(c.nilai_akun) AS nilai_trans_sp2d
        FROM "${schema}"."transaksi_kkp_${tahun}" c
        WHERE 1=1
          ${triwulan ? `AND c.triwulan <= :triwulan` : ""}
        GROUP BY TRIM(c.kdkppn), TRIM(c.kdsatker)
      )
      SELECT
        a.kdkppn,
        MAX(a.nmkppn) as nmkppn,
        COUNT(DISTINCT a.kdsatker) as jumlah_satker_up_kkp,
        COUNT(DISTINCT CASE WHEN s.nilai_trans_sp2d > 0 THEN a.kdsatker END) as jumlah_satker_transaksi,
        SUM(COALESCE(s.nilai_trans_sp2d, 0)) as nilai_transaksi,
        MAX(mk.sts_kirim_kppn) as sts_kirim_kppn,
        MAX(mk.tgkirim_kppn) as tgkirim_kppn
      FROM monitoring_agg a
      LEFT JOIN sp2d_agg s ON a.kdsatker = s.kdsatker AND a.kdkppn = s.kdkppn
      LEFT JOIN "laporan_2023"."monev_kkp" mk
        ON TRIM(mk.kdkppn) = TRIM(a.kdkppn)
        AND mk.tahun = :tahun_status
        ${triwulan ? `AND mk.triwulan = :triwulan` : ""}
      GROUP BY a.kdkppn
      ORDER BY a.kdkppn;
    `;

    const replacements: any = { triwulan, tahun_status: String(tahun).padStart(4, "0") };
    if (filterKanwil) replacements.kdkanwil = filterKanwil;
    if (filterKppn) replacements.kdkppn = filterKppn;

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

    const triwulanFilterMon = triwulan ? `AND a.triwulan <= :triwulan` : "";
    const kanwilFilterMon = filterKanwil
      ? `AND (TRIM(a.kdkanwil) = :kdkanwil OR TRIM(LEADING '0' FROM a.kdkanwil) = TRIM(LEADING '0' FROM :kdkanwil))`
      : "";

    const sql = `
      WITH monitoring_agg AS (
        SELECT
          TRIM(a.kdsatker) as kdsatker,
          TRIM(a.kdkanwil) as kdkanwil,
          MAX(a.nmlokasi) as nmlokasi,
          MAX(a.kdkppn) as kdkppn
        FROM "${schema}"."monitoring_kkp_${tahun}" a
        WHERE 1=1
        ${triwulanFilterMon}
        ${kanwilFilterMon}
        GROUP BY TRIM(a.kdkanwil), TRIM(a.kdsatker)
      ),
      sp2d_agg AS (
        SELECT
          TRIM(c.kdsatker) AS kdsatker,
          TRIM(c.kdkanwil) AS kdkanwil,
          SUM(c.nilai_akun) AS nilai_trans_sp2d
        FROM "${schema}"."transaksi_kkp_${tahun}" c
        WHERE 1=1
          ${triwulan ? `AND c.triwulan <= :triwulan` : ""}
        GROUP BY TRIM(c.kdkanwil), TRIM(c.kdsatker)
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
      LEFT JOIN sp2d_agg s ON a.kdsatker = s.kdsatker AND a.kdkanwil = s.kdkanwil
      LEFT JOIN "laporan_2023"."monev_kkp" mk
        ON TRIM(mk.kdkanwil) = TRIM(a.kdkanwil)
        AND mk.tahun = :tahun_status
        ${triwulan ? `AND mk.triwulan = :triwulan` : ""}
      GROUP BY a.kdkanwil
      ORDER BY a.kdkanwil;
    `;

    const replacements: any = { triwulan, tahun_status: String(tahun).padStart(4, "0") };
    if (filterKanwil) replacements.kdkanwil = filterKanwil;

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
      FROM "${schema}"."monitoring_kkp_${tahun}" a
      ${whereSql}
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
        TRIM(a.nmlokasi) AS nmlokasi
      FROM monitoring_kkp_${selectedYear} a
      ${whereSql}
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
