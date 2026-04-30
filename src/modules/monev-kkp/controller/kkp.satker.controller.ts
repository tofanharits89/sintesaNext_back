import { Request, Response } from "express";
import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import logger from "../../../config/logger.js";
import { cache } from "../../../services/infrastructure/cache/cache.js";
import { generateCacheKey } from "../../../utils/cacheHelpers.js";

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

      // Check if satker belongs to this KPPN in monitoring or rekap table
      const checkSatkerKppnSql = `
        SELECT kdkppn FROM (
          SELECT kdkppn FROM "${monSchema}"."monitoring_kkp_${tahun}" WHERE TRIM(kdsatker) = :kdsatker
          UNION ALL
          SELECT kdkppn FROM "${monSchema}"."rekap_kkp_${tahun}" WHERE TRIM(kdsatker) = :kdsatker
        ) AS sources
        WHERE (TRIM(kdkppn) = :userKppn OR TRIM(LEADING '0' FROM kdkppn) = TRIM(LEADING '0' FROM :userKppn))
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
          `[KKP-Kendala] User ${user.username} (KPPN ${userKppn}) attempted to save kendala for satker ${kdsatker} but satker was not found or belongs to different KPPN in ${monTable} or rekap_kkp_${tahun}`,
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

    // Invalidate cache
    const cacheKey = generateCacheKey("kkp:kendala", {
      tahun: String(tahun).padStart(4, "0"),
      triwulan: String(triwulan).charAt(0),
      kdsatker,
    });
    await cache.del(cacheKey);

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

    if (!kdsatker) {
      return res.status(400).json({
        success: false,
        message: "Kode Satker wajib diisi",
      });
    }

    const cacheKey = generateCacheKey("kkp:kendala", {
      tahun: String(tahun).padStart(4, "0"),
      triwulan: String(triwulan).charAt(0),
      kdsatker,
    });

    const cachedData = await cache.get(cacheKey);
    if (cachedData) {
      return res.status(200).json({
        success: true,
        data: cachedData,
        cached: true,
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

    const result = data && (data as any[]).length > 0 ? (data as any[])[0] : null;

    // Cache the result (even if null to prevent cache stampede)
    await cache.set(cacheKey, result, { ttl: 3600 }); // 1 hour

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error: any) {
    logger.error("Error in getKendala:", error);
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
      WITH satker_base AS (
        -- Get metadata from any available source for this specific satker
        SELECT 
          kdsatker, kddept, nmdept, nmsatker, kdkanwil, nmlokasi, kdkppn, nmkppn
        FROM (
          SELECT TRIM(kdsatker) as kdsatker, kddept, nmdept, nmsatker, kdkanwil, nmlokasi, kdkppn, nmkppn FROM "${schemaMonev}"."monitoring_kkp_${tahun}" WHERE TRIM(kdsatker) = :kdsatker
          UNION ALL
          SELECT TRIM(kdsatker) as kdsatker, kddept, nmdept, nmsatker, kdkanwil, nmkanwil as nmlokasi, kdkppn, nmkppn FROM "${schemaMonev}"."rekap_kkp_${tahun}" WHERE TRIM(kdsatker) = :kdsatker
          UNION ALL
          SELECT TRIM(kdsatker) as kdsatker, kddept, nmdept, nmsatker, kdkanwil, nmkanwil as nmlokasi, kdkppn, nmkppn FROM "${schemaLaporan}"."monev_kkp_satker" WHERE TRIM(kdsatker) = :kdsatker AND tahun = :tahun_pad
        ) AS sources
        LIMIT 1
      )
      SELECT
        sb.kddept, sb.nmdept, sb.kdsatker, sb.nmsatker, sb.kdkanwil, sb.nmlokasi as nmkanwil, sb.kdkppn, sb.nmkppn,
        s.nomor_pks, s.tanggal_pks, s.nomor_dispen, s.tanggal_dispen,
        s.jml_kartu_usul, s.tanggal_ctk_tagihan, s.tanggal_jth_tempo,
        b.nmbank AS bank_penerbit,
        p.no_surat AS nomor_surat_up, p.tg_surat AS tanggal_surat_up,
        r.nilai_total_up, r.nilai_up_kkp
      FROM satker_base sb
      LEFT JOIN "${schemaLaporan}"."monev_kkp_satker" s 
        ON TRIM(sb.kdsatker) = TRIM(s.kdsatker) AND s.tahun = :tahun_pad
      LEFT JOIN "${schemaMonev}"."monitoring_bank_kkp_${tahun}" b
        ON TRIM(sb.kdsatker) = TRIM(b.kdsatker)
      LEFT JOIN "${schemaMonev}"."persetujuan_kkp_${tahun}" p
        ON TRIM(sb.kdsatker) = TRIM(p.kdsatker)
      LEFT JOIN "${schemaMonev}"."rekap_kkp_${tahun}" r
        ON TRIM(sb.kdsatker) = TRIM(r.kdsatker)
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

    // 1. Fetch reference info from multiple possible sources to ensure it's found even if not in monitoring
    const refSql = `
      SELECT kdkanwil, nmkanwil, kdkppn, nmkppn, kddept, nmdept, nmsatker
      FROM (
        SELECT kdkanwil, nmkanwil, kdkppn, nmkppn, kddept, nmdept, nmsatker FROM "${schemaMonev}"."monitoring_kkp_${tahun}" WHERE TRIM(kdsatker) = :kdsatker
        UNION ALL
        SELECT kdkanwil, nmkanwil as nmkanwil, kdkppn, nmkppn, kddept, nmdept, nmsatker FROM "${schemaMonev}"."rekap_kkp_${tahun}" WHERE TRIM(kdsatker) = :kdsatker
        UNION ALL
        SELECT kdkanwil, nmkanwil as nmkanwil, kdkppn, nmkppn, kddept, nmdept, nmsatker FROM "${schemaLaporan}"."monev_kkp_satker" WHERE TRIM(kdsatker) = :kdsatker AND tahun = :tahun_pad
      ) AS sources
      LIMIT 1
    `;

    const refData: any = await sequelizeMonev.query(refSql, {
      type: QueryTypes.SELECT,
      replacements: { 
        kdsatker: String(kdsatker).trim(),
        tahun_pad: tahunPad
      },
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

/**
 * Delete kendala/hambatan data for a satker
 */
export const deleteKendala = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan, kdsatker } = req.query as any;
    const user = (req as any).user;

    if (!kdsatker || !triwulan) {
      return res.status(400).json({
        success: false,
        message: "Kode Satker dan Triwulan wajib diisi",
      });
    }

    // RBAC: Only KPPN users can delete kendala for their KPPN
    const userRole = String(user.role || "").toLowerCase();
    const isKppn = userRole === "kppn" || userRole === "3";

    if (isKppn) {
      const userKppn = String(user.kdkppn || "").trim();
      const monSchema = `monev${tahun}`;

      const checkSatkerKppnSql = `
        SELECT kdkppn FROM (
          SELECT kdkppn FROM "${monSchema}"."monitoring_kkp_${tahun}" WHERE TRIM(kdsatker) = :kdsatker
          UNION ALL
          SELECT kdkppn FROM "${monSchema}"."rekap_kkp_${tahun}" WHERE TRIM(kdsatker) = :kdsatker
        ) AS sources
        WHERE (TRIM(kdkppn) = :userKppn OR TRIM(LEADING '0' FROM kdkppn) = TRIM(LEADING '0' FROM :userKppn))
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
          `[KKP-Kendala] User ${user.username} (KPPN ${userKppn}) attempted to delete kendala for satker ${kdsatker} but satker was not found or belongs to different KPPN`,
        );
        return res.status(403).json({
          success: false,
          message: "Anda tidak memiliki akses untuk menghapus data satker ini",
        });
      }
    }

    const schema = "laporan_2023";
    const deleteSql = `
      DELETE FROM "${schema}"."monev_kkp_kendala"
      WHERE tahun = :tahun
        AND triwulan = :triwulan
        AND kdsatker = :kdsatker
    `;

    await sequelizeMonev.query(deleteSql, {
      type: QueryTypes.DELETE,
      replacements: {
        tahun: String(tahun).padStart(4, "0"),
        triwulan: String(triwulan).charAt(0),
        kdsatker: kdsatker,
      },
    });

    logger.info(
      `[KKP-Kendala] Deleted kendala for satker ${kdsatker}, tahun ${tahun}, triwulan ${triwulan} by user ${user.username}`,
    );

    return res.status(200).json({
      success: true,
      message: "Data kendala berhasil dihapus",
    });
  } catch (error: any) {
    logger.error("Error in deleteKendala:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

