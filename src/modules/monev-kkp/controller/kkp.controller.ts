import { Request, Response } from "express";
import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import logger from "../../../config/logger.js";

/**
 * Save or update kendala/hambatan data for a satker
 */
export const saveKendala = async (req: Request, res: Response) => {
  try {
    const {
      tahun = "2026",
      triwulan,
      kdsatker,
      kdba,
      kategori_kendala,
      detil_kendala,
      detil_masukan_kendala,
    } = req.body as any;
    const user = (req as any).user;

    // Validation
    if (!kdsatker) {
      return res.status(400).json({
        success: false,
        message: "Kode Satker wajib diisi",
      });
    }

    if (!kategori_kendala) {
      return res.status(400).json({
        success: false,
        message: "Kategori kendala wajib dipilih",
      });
    }

    // RBAC: Only KPPN users can save kendala for their KPPN
    const userRole = String(user.role || "").toLowerCase();
    const isKppn = userRole === "kppn" || userRole === "3";

    if (isKppn) {
      const userKppn = String(user.kdkppn || "").trim();
      const monSchema = `monev${tahun}`;
      const monTable = `monitoring_kkp_${tahun}`;

      // Check if satker belongs to this KPPN in monitoring table
      const checkSatkerKppnSql = `
        SELECT kdkppn 
        FROM "${monSchema}"."${monTable}"
        WHERE TRIM(kdsatker) = :kdsatker
          AND (TRIM(kdkppn) = :userKppn OR TRIM(LEADING '0' FROM kdkppn) = TRIM(LEADING '0' FROM :userKppn))
        LIMIT 1
      `;

      const satkerMatch = await sequelizeMonev.query(checkSatkerKppnSql, {
        type: QueryTypes.SELECT,
        replacements: {
          kdsatker: String(kdsatker).trim(),
          userKppn: userKppn,
        },
      });

      if (userKppn && (!satkerMatch || (satkerMatch as any[]).length === 0)) {
        logger.warn(
          `[KKP-Kendala] User ${user.username} (KPPN ${userKppn}) attempted to save kendala for satker ${kdsatker} but satker was not found or belongs to different KPPN in ${monTable}`,
        );
        return res.status(403).json({
          success: false,
          message: "Anda tidak memiliki akses untuk menyimpan data satker ini",
        });
      }
    }

    const schema = "laporan_2023";

    // Check if record already exists
    const checkSql = `
      SELECT id FROM "${schema}"."monev_kkp_kendala"
      WHERE tahun = :tahun
        AND triwulan = :triwulan
        AND kdsatker = :kdsatker
      LIMIT 1
    `;

    const existingRecord = await sequelizeMonev.query(checkSql, {
      type: QueryTypes.SELECT,
      replacements: {
        tahun: String(tahun).padStart(4, "0"),
        triwulan: String(triwulan).charAt(0),
        kdsatker: kdsatker,
      },
    });

    let result;
    const now = new Date();

    if (existingRecord && (existingRecord as any[]).length > 0) {
      // Update existing record
      const existingId = (existingRecord as any[])[0].id;
      const updateSql = `
        UPDATE "${schema}"."monev_kkp_kendala"
        SET 
          kdba = :kdba,
          kategori_kendala = :kategori_kendala,
          detil_kendala = :detil_kendala,
          detil_masukan_kendala = :detil_masukan_kendala,
          updated_at = :updated_at
        WHERE id = :id
      `;

      await sequelizeMonev.query(updateSql, {
        type: QueryTypes.UPDATE,
        replacements: {
          kdba: kdba || null,
          kategori_kendala,
          detil_kendala: detil_kendala || null,
          detil_masukan_kendala: detil_masukan_kendala || null,
          updated_at: now,
          id: existingId,
        },
      });

      logger.info(
        `[KKP-Kendala] Updated kendala for satker ${kdsatker}, tahun ${tahun}, triwulan ${triwulan}`,
      );
      result = { id: existingId, action: "update" };
    } else {
      // Get next ID
      const maxIdSql = `SELECT COALESCE(MAX(id), 0) + 1 as next_id FROM "${schema}"."monev_kkp_kendala"`;
      const maxIdResult = await sequelizeMonev.query(maxIdSql, {
        type: QueryTypes.SELECT,
      });
      const nextId = (maxIdResult as any[])[0]?.next_id || 1;

      // Insert new record
      const insertSql = `
        INSERT INTO "${schema}"."monev_kkp_kendala"
          (id, tahun, triwulan, kdsatker, kdba, kategori_kendala, detil_kendala, detil_masukan_kendala, created_at, updated_at)
        VALUES
          (:id, :tahun, :triwulan, :kdsatker, :kdba, :kategori_kendala, :detil_kendala, :detil_masukan_kendala, :created_at, :updated_at)
      `;

      await sequelizeMonev.query(insertSql, {
        type: QueryTypes.INSERT,
        replacements: {
          id: nextId,
          tahun: String(tahun).padStart(4, "0"),
          triwulan: String(triwulan).charAt(0),
          kdsatker,
          kdba: kdba || null,
          kategori_kendala,
          detil_kendala: detil_kendala || null,
          detil_masukan_kendala: detil_masukan_kendala || null,
          created_at: now,
          updated_at: now,
        },
      });

      logger.info(
        `[KKP-Kendala] Created new kendala for satker ${kdsatker}, tahun ${tahun}, triwulan ${triwulan}`,
      );
      result = { id: nextId, action: "insert" };
    }

    return res.status(200).json({
      success: true,
      message: "Data kendala berhasil disimpan",
      data: result,
    });
  } catch (error: any) {
    logger.error("Error in saveKendala:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

/**
 * Get kendala/hambatan data for a specific satker and triwulan
 */
export const getKendala = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan, kdsatker } = req.query as any;
    const user = (req as any).user;

    if (!kdsatker) {
      return res.status(400).json({
        success: false,
        message: "Kode Satker wajib diisi",
      });
    }

    const schema = "laporan_2023";

    const sql = `
      SELECT 
        id,
        tahun,
        triwulan,
        kdsatker,
        kdba,
        kategori_kendala,
        detil_kendala,
        detil_masukan_kendala,
        created_at,
        updated_at
      FROM "${schema}"."monev_kkp_kendala"
      WHERE tahun = :tahun
        AND triwulan = :triwulan
        AND kdsatker = :kdsatker
      LIMIT 1
    `;

    const data = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: {
        tahun: String(tahun).padStart(4, "0"),
        triwulan: String(triwulan).charAt(0),
        kdsatker,
      },
    });

    if (data && (data as any[]).length > 0) {
      return res.status(200).json({
        success: true,
        data: (data as any[])[0],
      });
    }

    return res.status(200).json({
      success: true,
      data: null,
    });
  } catch (error: any) {
    logger.error("Error in getKendala:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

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

    // SQL Helper for filters
    const buildFilter = (column: string, paramName: string) => {
      return `AND (TRIM(${column}) = :${paramName} OR TRIM(LEADING '0' FROM ${column}) = TRIM(LEADING '0' FROM :${paramName}))`;
    };

    const triwulanFilterMon = triwulan ? `AND a.triwulan <= :triwulan` : "";
    const triwulanFilterRek = triwulan ? `AND b.triwulan <= :triwulan` : "";
    const triwulanFilterTag = triwulan ? `AND t.triwulan <= :triwulan` : "";

    const kppnFilterMon = filterKppn ? buildFilter("a.kdkppn", "kdkppn") : "";
    const kppnFilterRek = filterKppn ? buildFilter("b.kdkppn", "kdkppn") : "";
    const kppnFilterTag = filterKppn ? buildFilter("t.kdkppn", "kdkppn") : "";

    const kanwilFilterMon = filterKanwil ? buildFilter("a.kdkanwil", "kdkanwil") : "";
    const kanwilFilterRek = filterKanwil ? buildFilter("b.kdkanwil", "kdkanwil") : "";
    const kanwilFilterTag = filterKanwil ? buildFilter("t.kdkanwil", "kdkanwil") : "";

    const sql = `
      WITH monitoring_agg AS (
        SELECT
          TRIM(a.kdsatker) as kdsatker,
          MAX(a.kddept) as kddept,
          MAX(a.nmsatker) as nmsatker,
          MAX(a.kdkppn) as kdkppn,
          MAX(a.nmkppn) as nmkppn,
          MAX(a.kdkanwil) as kdkanwil,
          MAX(a.nmlokasi) as nmlokasi,
          MAX(a.bank_penerbit) as bank_penerbit,
          MAX(a.jenis_kkp) as jenis_kkp,
          SUM(COALESCE(a.total_transaksi, 0)) AS total_trans
        FROM "${schema}"."monitoring_kkp_${tahun}" a
        WHERE 1=1
        ${triwulanFilterMon}
        ${kppnFilterMon}
        ${kanwilFilterMon}
        GROUP BY
          TRIM(a.kdsatker)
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
          TRIM(c.kdsatker) AS kdsatker,
          SUM(c.nilai_akun) AS nilai_trans_sp2d,
          STRING_AGG(DISTINCT c.no_sp2d, ', ') AS nomor_sp2d_list,
          STRING_AGG(DISTINCT TO_CHAR(c.tg_sp2d, 'DD-MM-YYYY'), ', ') AS tanggal_sp2d_list,
          STRING_AGG(DISTINCT c.nmakun, ', ') AS jenis_belanja_list
        FROM "${schema}"."transaksi_kkp_${tahun}" c
        WHERE 1=1
          ${triwulan ? `AND c.triwulan <= :triwulan` : ""}
        GROUP BY
          TRIM(c.kdsatker)
      ),

      kendala_agg AS (
        SELECT
          TRIM(k.kdsatker) as kdsatker,
          MAX(k.kategori_kendala) as kategori_kendala,
          MAX(k.detil_kendala) as detil_kendala,
          MAX(k.detil_masukan_kendala) as detil_masukan_kendala
        FROM "laporan_2023"."monev_kkp_kendala" k
        WHERE k.tahun = :tahun_kendala
          AND k.triwulan = :triwulan_kendala
        GROUP BY TRIM(k.kdsatker)
      ),

      tagihan_agg AS (
        SELECT
          TRIM(t.kdsatker) AS kdsatker,
          SUM(t.nilai_tagihan) AS nilai_tagihan
        FROM "${schema}"."tagihan_kkp_${tahun}" t
        WHERE 1=1
        ${triwulanFilterTag}
        ${kppnFilterTag}
        ${kanwilFilterTag}
        GROUP BY TRIM(t.kdsatker)
      ),

      persetujuan_agg AS (
        SELECT
          TRIM(p.kdsatker) as kdsatker,
          MAX(p.no_surat) as no_surat,
          MAX(p.tg_surat) as tg_surat
        FROM "${schema}"."persetujuan_kkp_${tahun}" p
        GROUP BY TRIM(p.kdsatker)
      )

      SELECT
        m.kddept,
        m.kdsatker,
        m.nmsatker,
        m.kdkppn,
        m.nmkppn,
        m.kdkanwil,
        m.nmlokasi,
        m.bank_penerbit,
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
        sat.nomor_pks,
        sat.tanggal_pks,
        sat.tanggal_ctk_tagihan,
        sat.tanggal_jth_tempo,
        p.no_surat AS nomor_surat_up,
        p.tg_surat AS tanggal_surat_up
      FROM monitoring_agg m
      LEFT JOIN kartu_agg dk ON m.kdsatker = dk.kdsatker
      LEFT JOIN rekap_agg r ON m.kdsatker = r.kdsatker
      LEFT JOIN sp2d_agg s ON m.kdsatker = s.kdsatker
      LEFT JOIN tagihan_agg tg ON m.kdsatker = tg.kdsatker
      LEFT JOIN kendala_agg k ON m.kdsatker = k.kdsatker
      LEFT JOIN "laporan_2023"."monev_kkp_satker" sat 
        ON TRIM(m.kdsatker) = TRIM(sat.kdsatker) AND sat.tahun = :tahun_kendala
      LEFT JOIN persetujuan_agg p ON m.kdsatker = p.kdsatker
      ORDER BY m.kdkppn, m.kdsatker;
    `;

    const replacements: any = {
      tahun_kendala: String(tahun).padStart(4, "0"),
      triwulan_kendala: String(triwulan).charAt(0),
      tahun: String(tahun),
    };
    if (triwulan) replacements.triwulan = triwulan;
    if (filterKppn) replacements.kdkppn = filterKppn;
    if (filterKanwil) replacements.kdkanwil = filterKanwil;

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
 * Submit KPPN report - sets sts_kirim_kppn and tgkirim_kppn
 */
export const kirimLaporan = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan } = req.body as any;
    const user = (req as any).user;

    if (!triwulan) {
      return res.status(400).json({
        success: false,
        message: "Triwulan wajib diisi",
      });
    }

    // RBAC: Only KPPN users can submit
    const userRole = String(user.role || "").toLowerCase();
    const isKppn = userRole === "kppn" || userRole === "3";

    if (!isKppn) {
      return res.status(403).json({
        success: false,
        message: "Hanya user KPPN yang dapat mengirim laporan",
      });
    }

    const userKppn = String(user.kdkppn || "").trim();
    const userKanwil = String(user.kdkanwil || "").trim();

    if (!userKppn) {
      return res.status(403).json({
        success: false,
        message: "User KPPN tidak memiliki kdkppn. Hubungi administrator.",
      });
    }

    const schema = "laporan_2023";
    const tahunPadded = String(tahun).padStart(4, "0");
    const triwulanChar = String(triwulan).charAt(0);
    const now = new Date();

    // Validate if previous quarter has been sent (only for Q2, Q3, Q4)
    const triwulanInt = parseInt(triwulanChar);
    if (triwulanInt > 1) {
      const prevTriwulan = String(triwulanInt - 1);
      const checkPrevSql = `
        SELECT id, sts_kirim_kppn
        FROM "${schema}"."monev_kkp"
        WHERE TRIM(kdkppn) = :kdkppn
          AND tahun = :tahun
          AND triwulan = :prevTriwulan
        LIMIT 1
      `;
      const prevExisting = await sequelizeMonev.query(checkPrevSql, {
        type: QueryTypes.SELECT,
        replacements: {
          kdkppn: userKppn,
          tahun: tahunPadded,
          prevTriwulan: prevTriwulan,
        },
      });

      const isPrevSent =
        prevExisting &&
        (prevExisting as any[]).length > 0 &&
        String((prevExisting as any[])[0].sts_kirim_kppn || "").trim() === "1";

      if (!isPrevSent) {
        return res.status(400).json({
          success: false,
          message: `Laporan Triwulan ${prevTriwulan} belum dikirim. Harap kirim Laporan Triwulan ${prevTriwulan} terlebih dahulu.`,
        });
      }
    }

    // Check if record already exists
    const checkSql = `
      SELECT id, sts_kirim_kppn, tgkirim_kppn
      FROM "${schema}"."monev_kkp"
      WHERE TRIM(kdkppn) = :kdkppn
        AND tahun = :tahun
        AND triwulan = :triwulan
      LIMIT 1
    `;

    const existing = await sequelizeMonev.query(checkSql, {
      type: QueryTypes.SELECT,
      replacements: {
        kdkppn: userKppn,
        tahun: tahunPadded,
        triwulan: triwulanChar,
      },
    });

    if (existing && (existing as any[]).length > 0) {
      const row = (existing as any[])[0];
      if (String(row.sts_kirim_kppn || "").trim() === "1") {
        return res.status(400).json({
          success: false,
          message: "Laporan sudah dikirim sebelumnya",
          data: {
            sts_kirim_kppn: row.sts_kirim_kppn,
            tgkirim_kppn: row.tgkirim_kppn,
          },
        });
      }

      // Update existing record
      const updateSql = `
        UPDATE "${schema}"."monev_kkp"
        SET sts_kirim_kppn = '1', tgkirim_kppn = :tgkirim
        WHERE id = :id
      `;
      await sequelizeMonev.query(updateSql, {
        type: QueryTypes.UPDATE,
        replacements: { tgkirim: now, id: row.id },
      });

      logger.info(
        `[KKP-Kirim] Updated laporan status for KPPN ${userKppn}, tahun ${tahunPadded}, triwulan ${triwulanChar}`,
      );
    } else {
      // Insert new record
      const maxIdSql = `SELECT COALESCE(MAX(id), 0) + 1 as next_id FROM "${schema}"."monev_kkp"`;
      const maxIdResult = await sequelizeMonev.query(maxIdSql, {
        type: QueryTypes.SELECT,
      });
      const nextId = (maxIdResult as any[])[0]?.next_id || 1;

      const insertSql = `
        INSERT INTO "${schema}"."monev_kkp"
          (id, tahun, triwulan, kdkanwil, kdkppn, sts_kirim_kppn, tgkirim_kppn)
        VALUES
          (:id, :tahun, :triwulan, :kdkanwil, :kdkppn, '1', :tgkirim)
      `;
      await sequelizeMonev.query(insertSql, {
        type: QueryTypes.INSERT,
        replacements: {
          id: nextId,
          tahun: tahunPadded,
          triwulan: triwulanChar,
          kdkanwil: userKanwil || null,
          kdkppn: userKppn,
          tgkirim: now,
        },
      });

      logger.info(
        `[KKP-Kirim] Inserted laporan status for KPPN ${userKppn}, tahun ${tahunPadded}, triwulan ${triwulanChar}`,
      );
    }

    return res.status(200).json({
      success: true,
      message: "Laporan berhasil dikirim",
      data: {
        sts_kirim_kppn: "1",
        tgkirim_kppn: now,
      },
    });
  } catch (error: any) {
    logger.error("Error in kirimLaporan:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

/**
 * Get laporan status for a KPPN
 */
export const getStatusLaporan = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan } = req.query as any;
    const user = (req as any).user;

    if (!triwulan) {
      return res.status(400).json({
        success: false,
        message: "Triwulan wajib diisi",
      });
    }

    // RBAC: determine kdkppn based on user role
    const userRole = String(user.role || "").toLowerCase();
    const isKppn = userRole === "kppn" || userRole === "3";
    const userKppn = String(user.kdkppn || "").trim();

    if (isKppn && !userKppn) {
      return res.status(403).json({
        success: false,
        message: "User KPPN tidak memiliki kdkppn. Hubungi administrator.",
      });
    }

    const schema = "laporan_2023";

    const sql = `
      SELECT sts_kirim_kppn, tgkirim_kppn
      FROM "${schema}"."monev_kkp"
      WHERE TRIM(kdkppn) = :kdkppn
        AND tahun = :tahun
        AND triwulan = :triwulan
      LIMIT 1
    `;

    const data = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: {
        kdkppn: userKppn,
        tahun: String(tahun).padStart(4, "0"),
        triwulan: String(triwulan).charAt(0),
      },
    });

    if (data && (data as any[]).length > 0) {
      const row = (data as any[])[0];
      return res.status(200).json({
        success: true,
        data: {
          sts_kirim_kppn: String(row.sts_kirim_kppn || "").trim(),
          tgkirim_kppn: row.tgkirim_kppn,
        },
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        sts_kirim_kppn: "0",
        tgkirim_kppn: null,
      },
    });
  } catch (error: any) {
    logger.error("Error in getStatusLaporan:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

/**
 * Submit Kanwil report - sets sts_kirim_kanwil and tgkirim_kanwil
 * for ALL KPPN records under this kanwil for the given tahun+triwulan
 */
export const kirimLaporanKanwil = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan } = req.body as any;
    const user = (req as any).user;

    if (!triwulan) {
      return res.status(400).json({
        success: false,
        message: "Triwulan wajib diisi",
      });
    }

    // RBAC: Only Kanwil users can submit
    const userRole = String(user.role || "").toLowerCase();
    const isKanwil =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");

    if (!isKanwil) {
      return res.status(403).json({
        success: false,
        message: "Hanya user Kanwil yang dapat mengirim laporan",
      });
    }

    const userKanwil = String(user.kdkanwil || "").trim();

    if (!userKanwil) {
      return res.status(403).json({
        success: false,
        message: "User Kanwil tidak memiliki kdkanwil. Hubungi administrator.",
      });
    }

    const schema = "laporan_2023";
    const tahunPadded = String(tahun).padStart(4, "0");
    const triwulanChar = String(triwulan).charAt(0);
    const now = new Date();

    // 1. Check if kanwil already sent for this tahun+triwulan
    const checkSql = `
      SELECT id, sts_kirim_kanwil, tgkirim_kanwil
      FROM "${schema}"."monev_kkp"
      WHERE TRIM(kdkanwil) = :kdkanwil
        AND tahun = :tahun
        AND triwulan = :triwulan
        AND TRIM(sts_kirim_kanwil) = '1'
      LIMIT 1
    `;

    const alreadySent = await sequelizeMonev.query(checkSql, {
      type: QueryTypes.SELECT,
      replacements: {
        kdkanwil: userKanwil,
        tahun: tahunPadded,
        triwulan: triwulanChar,
      },
    });

    if (alreadySent && (alreadySent as any[]).length > 0) {
      const row = (alreadySent as any[])[0];
      return res.status(400).json({
        success: false,
        message: "Laporan sudah dikirim sebelumnya",
        data: {
          sts_kirim_kanwil: row.sts_kirim_kanwil,
          tgkirim_kanwil: row.tgkirim_kanwil,
        },
      });
    }

    // 2. Get all KPPNs under this kanwil from reference table
    const kppnListSql = `
      SELECT DISTINCT TRIM(kdkppn) as kdkppn
      FROM dbref.t_kppn_2024
      WHERE TRIM(kdkanwil) = :kdkanwil
        AND TRIM(kdkppn) <> ''
    `;
    const kppnRows = await sequelizeMonev.query(kppnListSql, {
      type: QueryTypes.SELECT,
      replacements: { kdkanwil: userKanwil },
    });
    const allKppns = (kppnRows as any[]).map((r: any) => String(r.kdkppn).trim());

    logger.info(
      `[KKP-Kirim-Kanwil] Found ${allKppns.length} KPPNs under kanwil ${userKanwil}: ${allKppns.join(", ")}`,
    );

    // 3. Bulk update all existing records for this kanwil+tahun+triwulan
    const bulkUpdateSql = `
      UPDATE "${schema}"."monev_kkp"
      SET sts_kirim_kanwil = '1', tgkirim_kanwil = :tgkirim
      WHERE TRIM(kdkanwil) = :kdkanwil
        AND tahun = :tahun
        AND triwulan = :triwulan
    `;
    await sequelizeMonev.query(bulkUpdateSql, {
      type: QueryTypes.UPDATE,
      replacements: {
        tgkirim: now,
        kdkanwil: userKanwil,
        tahun: tahunPadded,
        triwulan: triwulanChar,
      },
    });

    // 4. Find KPPNs that don't have records yet and insert them
    const existingKppnSql = `
      SELECT DISTINCT TRIM(kdkppn) as kdkppn
      FROM "${schema}"."monev_kkp"
      WHERE TRIM(kdkanwil) = :kdkanwil
        AND tahun = :tahun
        AND triwulan = :triwulan
    `;
    const existingKppnRows = await sequelizeMonev.query(existingKppnSql, {
      type: QueryTypes.SELECT,
      replacements: {
        kdkanwil: userKanwil,
        tahun: tahunPadded,
        triwulan: triwulanChar,
      },
    });
    const existingKppns = new Set(
      (existingKppnRows as any[]).map((r: any) => String(r.kdkppn).trim()),
    );
    const missingKppns = allKppns.filter((kppn) => !existingKppns.has(kppn));

    if (missingKppns.length > 0) {
      // Get next ID
      const maxIdSql = `SELECT COALESCE(MAX(id), 0) as max_id FROM "${schema}"."monev_kkp"`;
      const maxIdResult = await sequelizeMonev.query(maxIdSql, {
        type: QueryTypes.SELECT,
      });
      let nextId = ((maxIdResult as any[])[0]?.max_id || 0) + 1;

      for (const kdkppn of missingKppns) {
        const insertSql = `
          INSERT INTO "${schema}"."monev_kkp"
            (id, tahun, triwulan, kdkanwil, kdkppn, sts_kirim_kanwil, tgkirim_kanwil)
          VALUES
            (:id, :tahun, :triwulan, :kdkanwil, :kdkppn, '1', :tgkirim)
        `;
        await sequelizeMonev.query(insertSql, {
          type: QueryTypes.INSERT,
          replacements: {
            id: nextId,
            tahun: tahunPadded,
            triwulan: triwulanChar,
            kdkanwil: userKanwil,
            kdkppn: kdkppn,
            tgkirim: now,
          },
        });
        nextId++;
      }

      logger.info(
        `[KKP-Kirim-Kanwil] Inserted ${missingKppns.length} new records for KPPNs: ${missingKppns.join(", ")}`,
      );
    }

    const totalUpdated = existingKppns.size;
    const totalInserted = missingKppns.length;
    logger.info(
      `[KKP-Kirim-Kanwil] Kanwil ${userKanwil}, tahun ${tahunPadded}, triwulan ${triwulanChar}: updated ${totalUpdated}, inserted ${totalInserted}`,
    );

    return res.status(200).json({
      success: true,
      message: "Laporan berhasil dikirim",
      data: {
        sts_kirim_kanwil: "1",
        tgkirim_kanwil: now,
        total_kppn_updated: totalUpdated + totalInserted,
      },
    });
  } catch (error: any) {
    logger.error("Error in kirimLaporanKanwil:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

/**
 * Get laporan status for a Kanwil
 * Also returns KPPN completion status (how many KPPNs have sent their reports)
 */
export const getStatusLaporanKanwil = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan } = req.query as any;
    const user = (req as any).user;

    if (!triwulan) {
      return res.status(400).json({
        success: false,
        message: "Triwulan wajib diisi",
      });
    }

    const userRole = String(user.role || "").toLowerCase();
    const isKanwil =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");
    const userKanwil = String(user.kdkanwil || "").trim();

    if (isKanwil && !userKanwil) {
      return res.status(403).json({
        success: false,
        message: "User Kanwil tidak memiliki kdkanwil. Hubungi administrator.",
      });
    }

    const schema = "laporan_2023";
    const tahunPadded = String(tahun).padStart(4, "0");
    const triwulanChar = String(triwulan).charAt(0);

    // 1. Get kanwil submission status
    const kanwilSql = `
      SELECT sts_kirim_kanwil, tgkirim_kanwil
      FROM "${schema}"."monev_kkp"
      WHERE TRIM(kdkanwil) = :kdkanwil
        AND tahun = :tahun
        AND triwulan = :triwulan
        AND TRIM(sts_kirim_kanwil) = '1'
      LIMIT 1
    `;

    const kanwilData = await sequelizeMonev.query(kanwilSql, {
      type: QueryTypes.SELECT,
      replacements: {
        kdkanwil: userKanwil,
        tahun: tahunPadded,
        triwulan: triwulanChar,
      },
    });

    let stsKirimKanwil = "0";
    let tgkirimKanwil = null;
    if (kanwilData && (kanwilData as any[]).length > 0) {
      const row = (kanwilData as any[])[0];
      stsKirimKanwil = String(row.sts_kirim_kanwil || "").trim();
      tgkirimKanwil = row.tgkirim_kanwil;
    }

    // 2. Check KPPN completion: count total KPPNs and how many have sent
    const kppnCompletionSql = `
      SELECT
        COUNT(DISTINCT TRIM(a.kdkppn)) as total_kppn,
        COUNT(DISTINCT CASE WHEN TRIM(mk.sts_kirim_kppn) = '1' THEN TRIM(a.kdkppn) END) as kppn_sent
      FROM dbref.t_kppn_2024 a
      LEFT JOIN "${schema}"."monev_kkp" mk
        ON TRIM(mk.kdkppn) = TRIM(a.kdkppn)
        AND mk.tahun = :tahun
        AND mk.triwulan = :triwulan
      WHERE TRIM(a.kdkanwil) = :kdkanwil
        AND TRIM(a.kdkppn) <> ''
    `;

    const kppnData = await sequelizeMonev.query(kppnCompletionSql, {
      type: QueryTypes.SELECT,
      replacements: {
        kdkanwil: userKanwil,
        tahun: tahunPadded,
        triwulan: triwulanChar,
      },
    });

    const totalKppn = Number((kppnData as any[])[0]?.total_kppn || 0);
    const kppnSent = Number((kppnData as any[])[0]?.kppn_sent || 0);
    const allKppnSent = totalKppn > 0 && kppnSent >= totalKppn;

    return res.status(200).json({
      success: true,
      data: {
        sts_kirim_kanwil: stsKirimKanwil,
        tgkirim_kanwil: tgkirimKanwil,
        total_kppn: totalKppn,
        kppn_sent: kppnSent,
        all_kppn_sent: allKppnSent,
      },
    });
  } catch (error: any) {
    logger.error("Error in getStatusLaporanKanwil:", error);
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
    const userRole = String(user.role || "").toLowerCase();
    const isKppnUser = userRole === "kppn" || userRole === "3";
    const isKanwilUser =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");

    const { kdkanwil } = req.query as any;
    const effectiveKdkppn = isKppnUser ? String(user.kdkppn || "").trim() : "";
    const effectiveKdkanwil = isKanwilUser
      ? String(user.kdkanwil || "").trim()
      : kdkanwil && kdkanwil !== "all"
        ? String(kdkanwil).trim()
        : "";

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
    const replacements: Record<string, any> = {};

    if (effectiveKdkppn) {
      whereParts.push("TRIM(a.kdkppn) = :kdkppn");
      replacements.kdkppn = effectiveKdkppn;
    }
    if (effectiveKdkanwil) {
      whereParts.push("TRIM(a.kdkanwil) = :kdkanwil");
      replacements.kdkanwil = effectiveKdkanwil;
    }

    const whereSql = `WHERE ${whereParts.join(" AND ")}`;

    const sql = `
      SELECT DISTINCT
        TRIM(a.kdkppn) AS kdkppn,
        TRIM(a.nmkppn) AS nmkppn
      FROM dbref.t_kppn_2024 a
      ${whereSql}
      ORDER BY TRIM(a.kdkppn)
    `;

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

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
        b.bank_penerbit,
        a.jns_kkp_belanja,
        a.jns_kkp_prinsipal,
        a.nilai_limit
      FROM "${schema}"."data_kartu_kkp_${tahun}" a
      INNER JOIN "${schema}"."monitoring_kkp_${tahun}" b ON a.no_kartu = b.nomor_kartu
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
 * Get detailed information for a single satker, including manual inputs and reference data
 */
export const getKkpSatkerDetail = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", kdsatker } = req.query as any;

    if (!kdsatker) {
      return res.status(400).json({ success: false, message: "kdsatker is required" });
    }

    const schemaMonev = `monev${tahun}`;
    const schemaLaporan = "laporan_2023";

    const sql = `
      SELECT
        m.kddept, m.nmdept, m.kdsatker, m.nmsatker, m.kdkanwil, m.nmlokasi as nmkanwil, m.kdkppn, m.nmkppn,
        s.nomor_pks, s.tanggal_pks, s.nomor_dispen, s.tanggal_dispen,
        s.jml_kartu_usul, s.tanggal_ctk_tagihan, s.tanggal_jth_tempo,
        b.nmbank AS bank_penerbit,
        p.no_surat AS nomor_surat_up, p.tg_surat AS tanggal_surat_up,
        r.nilai_total_up, r.nilai_up_kkp
      FROM "${schemaMonev}"."monitoring_kkp_${tahun}" m
      LEFT JOIN "${schemaLaporan}"."monev_kkp_satker" s 
        ON TRIM(m.kdsatker) = TRIM(s.kdsatker) AND s.tahun = :tahun_pad
      LEFT JOIN "${schemaMonev}"."monitoring_bank_kkp_${tahun}" b
        ON TRIM(m.kdsatker) = TRIM(b.kdsatker)
      LEFT JOIN "${schemaMonev}"."persetujuan_kkp_${tahun}" p
        ON TRIM(m.kdsatker) = TRIM(p.kdsatker)
      LEFT JOIN "${schemaMonev}"."rekap_kkp_${tahun}" r
        ON TRIM(m.kdsatker) = TRIM(r.kdsatker)
      WHERE TRIM(m.kdsatker) = :kdsatker
      LIMIT 1
    `;

    const data = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: {
        kdsatker: String(kdsatker).trim(),
        tahun_pad: String(tahun).padStart(4, "0"),
      },
    });

    if (data && data.length > 0) {
      return res.status(200).json({ success: true, data: data[0] });
    }

    return res.status(404).json({ success: false, message: "Data satker tidak ditemukan" });
  } catch (error: any) {
    logger.error("Error in getKkpSatkerDetail:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

/**
 * Save or update manual satker details (PKS and Dispensasi)
 */
export const saveKkpSatkerDetail = async (req: Request, res: Response) => {
  try {
    const {
      tahun = "2026",
      kdsatker,
      nomor_pks,
      tanggal_pks,
      nomor_dispen,
      tanggal_dispen,
      jml_kartu_usul,
      tanggal_ctk_tagihan,
      tanggal_jth_tempo,
    } = req.body as any;
    const user = (req as any).user;

    if (!kdsatker) {
      return res.status(400).json({ success: false, message: "kdsatker is required" });
    }

    const schemaMonev = `monev${tahun}`;
    const schemaLaporan = "laporan_2023";
    const tahunPad = String(tahun).padStart(4, "0");

    // 1. Fetch reference info from monitoring table to ensure it's up to date
    const refSql = `
      SELECT kdkanwil, nmkanwil, kdkppn, nmkppn, kddept, nmdept, nmsatker
      FROM "${schemaMonev}"."monitoring_kkp_${tahun}"
      WHERE TRIM(kdsatker) = :kdsatker
      LIMIT 1
    `;

    const refData: any = await sequelizeMonev.query(refSql, {
      type: QueryTypes.SELECT,
      replacements: { kdsatker: String(kdsatker).trim() },
    });

    if (!refData || refData.length === 0) {
      return res.status(404).json({ success: false, message: "Satker reference data not found" });
    }

    const satkerInfo = refData[0];

    // RBAC: Only KPPN users can save details for their KPPN
    const userRole = String(user.role || "").toLowerCase();
    const isKppn = userRole === "kppn" || userRole === "3";

    if (isKppn) {
      const userKppn = String(user.kdkppn || "").trim();
      const satkerKppn = String(satkerInfo.kdkppn || "").trim();

      const normalize = (val: string) => val.replace(/^0+/, "");
      if (userKppn && normalize(userKppn) !== normalize(satkerKppn)) {
        logger.warn(
          `[KKP-SatkerDetail] User ${user.username} (KPPN ${userKppn}) attempted to save details for satker ${kdsatker} (KPPN ${satkerKppn})`,
        );
        return res.status(403).json({
          success: false,
          message: "Anda tidak memiliki akses untuk menyimpan data satker ini",
        });
      }
    }

    // 2. Check if record exists in monev_kkp_satker
    const checkSql = `
      SELECT id FROM "${schemaLaporan}"."monev_kkp_satker"
      WHERE TRIM(kdsatker) = :kdsatker AND tahun = :tahun
      LIMIT 1
    `;

    const existing = await sequelizeMonev.query(checkSql, {
      type: QueryTypes.SELECT,
      replacements: { kdsatker: String(kdsatker).trim(), tahun: tahunPad },
    });

    if (existing && existing.length > 0) {
      // Update
      const updateSql = `
        UPDATE "${schemaLaporan}"."monev_kkp_satker"
        SET 
          nomor_pks = :nomor_pks,
          tanggal_pks = :tanggal_pks,
          nomor_dispen = :nomor_dispen,
          tanggal_dispen = :tanggal_dispen,
          jml_kartu_usul = :jml_kartu_usul,
          tanggal_ctk_tagihan = :tanggal_ctk_tagihan,
          tanggal_jth_tempo = :tanggal_jth_tempo,
          kdkanwil = :kdkanwil,
          nmkanwil = :nmkanwil,
          kdkppn = :kdkppn,
          nmkppn = :nmkppn,
          kddept = :kddept,
          nmdept = :nmdept,
          nmsatker = :nmsatker,
          updated_at = NOW()
        WHERE id = :id
      `;

      await sequelizeMonev.query(updateSql, {
        type: QueryTypes.UPDATE,
        replacements: {
          nomor_pks: nomor_pks || null,
          tanggal_pks: tanggal_pks || null,
          nomor_dispen: nomor_dispen || null,
          tanggal_dispen: tanggal_dispen || null,
          jml_kartu_usul: jml_kartu_usul || null,
          tanggal_ctk_tagihan: tanggal_ctk_tagihan || null,
          tanggal_jth_tempo: tanggal_jth_tempo || null,
          kdkanwil: satkerInfo.kdkanwil,
          nmkanwil: satkerInfo.nmkanwil,
          kdkppn: satkerInfo.kdkppn,
          nmkppn: satkerInfo.nmkppn,
          kddept: satkerInfo.kddept,
          nmdept: satkerInfo.nmdept,
          nmsatker: satkerInfo.nmsatker,
          id: (existing[0] as any).id
        }
      });
    } else {
      // Insert
      const maxIdSql = `SELECT COALESCE(MAX(id), 0) + 1 as next_id FROM "${schemaLaporan}"."monev_kkp_satker"`;
      const maxIdResult: any = await sequelizeMonev.query(maxIdSql, { type: QueryTypes.SELECT });
      const nextId = maxIdResult[0].next_id;

      const insertSql = `
        INSERT INTO "${schemaLaporan}"."monev_kkp_satker" (
          id, tahun, kdsatker, nmsatker, kddept, nmdept, kdkanwil, nmkanwil, kdkppn, nmkppn,
          nomor_pks, tanggal_pks, nomor_dispen, tanggal_dispen, 
          jml_kartu_usul, tanggal_ctk_tagihan, tanggal_jth_tempo,
          created_at, updated_at
        ) VALUES (
          :id, :tahun, :kdsatker, :nmsatker, :kddept, :nmdept, :kdkanwil, :nmkanwil, :kdkppn, :nmkppn,
          :nomor_pks, :tanggal_pks, :nomor_dispen, :tanggal_dispen,
          :jml_kartu_usul, :tanggal_ctk_tagihan, :tanggal_jth_tempo,
          NOW(), NOW()
        )
      `;

      await sequelizeMonev.query(insertSql, {
        type: QueryTypes.INSERT,
        replacements: {
          id: nextId,
          tahun: tahunPad,
          kdsatker: String(kdsatker).trim(),
          nmsatker: satkerInfo.nmsatker,
          kddept: satkerInfo.kddept,
          nmdept: satkerInfo.nmdept,
          kdkanwil: satkerInfo.kdkanwil,
          nmkanwil: satkerInfo.nmkanwil,
          kdkppn: satkerInfo.kdkppn,
          nmkppn: satkerInfo.nmkppn,
          nomor_pks: nomor_pks || null,
          tanggal_pks: tanggal_pks || null,
          nomor_dispen: nomor_dispen || null,
          tanggal_dispen: tanggal_dispen || null,
          jml_kartu_usul: jml_kartu_usul || null,
          tanggal_ctk_tagihan: tanggal_ctk_tagihan || null,
          tanggal_jth_tempo: tanggal_jth_tempo || null
        }
      });
    }

    return res.status(200).json({ success: true, message: "Data satker berhasil disimpan" });
  } catch (error: any) {
    logger.error("Error in saveKkpSatkerDetail:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};
