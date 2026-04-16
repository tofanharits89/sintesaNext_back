import { Request, Response } from "express";
import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import logger from "../../../config/logger.js";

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
      WHERE (TRIM(kdkppn) = :kdkppn OR TRIM(kdkppn) = :kdkppn_unpadded OR TRIM(kdkppn) = :kdkppn_padded)
        AND tahun = :tahun
        AND triwulan = :triwulan
      LIMIT 1
    `;

    const replacements: any = {
      kdkppn: userKppn,
      kdkppn_unpadded: userKppn.replace(/^0+/, ""),
      kdkppn_padded: userKppn.padStart(3, "0"),
      tahun: String(tahun).padStart(4, "0"),
      triwulan: String(triwulan).charAt(0),
    };

    const data = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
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
      WHERE (TRIM(kdkanwil) = :kdkanwil OR TRIM(kdkanwil) = :kdkanwil_unpadded OR TRIM(kdkanwil) = :kdkanwil_padded)
        AND tahun = :tahun
        AND triwulan = :triwulan
        AND TRIM(sts_kirim_kanwil) = '1'
      LIMIT 1
    `;

    const replacements: any = {
      kdkanwil: userKanwil,
      kdkanwil_unpadded: userKanwil.replace(/^0+/, ""),
      kdkanwil_padded: userKanwil.padStart(2, "0"),
      tahun: tahunPadded,
      triwulan: triwulanChar,
    };

    const alreadySent = await sequelizeMonev.query(checkSql, {
      type: QueryTypes.SELECT,
      replacements,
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
      FROM dbref.t_kppn_2024 a
      WHERE TRIM(a.kdkanwil) = :kdkanwil
        AND TRIM(a.kdkppn) <> ''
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
      WHERE (TRIM(kdkanwil) = :kdkanwil OR TRIM(kdkanwil) = :kdkanwil_unpadded OR TRIM(kdkanwil) = :kdkanwil_padded)
        AND tahun = :tahun
        AND triwulan = :triwulan
    `;
    await sequelizeMonev.query(bulkUpdateSql, {
      type: QueryTypes.UPDATE,
      replacements: {
        tgkirim: now,
        kdkanwil: userKanwil,
        kdkanwil_unpadded: userKanwil.replace(/^0+/, ""),
        kdkanwil_padded: userKanwil.padStart(2, "0"),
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
      WHERE (TRIM(kdkanwil) = :kdkanwil OR TRIM(kdkanwil) = :kdkanwil_unpadded OR TRIM(kdkanwil) = :kdkanwil_padded)
        AND tahun = :tahun
        AND triwulan = :triwulan
        AND TRIM(sts_kirim_kanwil) = '1'
      LIMIT 1
    `;

    const kanwilReplacements: any = {
      kdkanwil: userKanwil,
      kdkanwil_unpadded: userKanwil.replace(/^0+/, ""),
      kdkanwil_padded: userKanwil.padStart(2, "0"),
      tahun: tahunPadded,
      triwulan: triwulanChar,
    };

    const kanwilData = await sequelizeMonev.query(kanwilSql, {
      type: QueryTypes.SELECT,
      replacements: kanwilReplacements,
    });

    let stsKirimKanwil = "0";
    let tgkirimKanwil = null;
    if (kanwilData && (kanwilData as any[]).length > 0) {
      const row = (kanwilData as any[])[0];
      stsKirimKanwil = String(row.sts_kirim_kanwil || "").trim();
      tgkirimKanwil = row.tgkirim_kanwil;
    }

    // 2. Check KPPN completion based on rekap_kkp data
    // This ensures consistency with what is shown on the dashboard
    const rekapSchema = `monev${tahun}`;
    const kppnCompletionSql = `
      SELECT
        COUNT(DISTINCT TRIM(r.kdkppn)) as total_kppn,
        COUNT(DISTINCT CASE WHEN TRIM(mk.sts_kirim_kppn) = '1' THEN TRIM(r.kdkppn) END) as kppn_sent
      FROM "${rekapSchema}"."rekap_kkp_${tahun}" r
      LEFT JOIN "${schema}"."monev_kkp" mk
        ON TRIM(mk.kdkppn) = TRIM(r.kdkppn)
        AND mk.tahun = :tahun
        AND mk.triwulan = :triwulan
      WHERE (TRIM(r.kdkanwil) = :kdkanwil OR TRIM(r.kdkanwil) = :kdkanwil_unpadded OR TRIM(r.kdkanwil) = :kdkanwil_padded)
        AND r.nilai_up_kkp > 0
    `;

    const kppnData = await sequelizeMonev.query(kppnCompletionSql, {
      type: QueryTypes.SELECT,
      replacements: kanwilReplacements,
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
 * Reset KPPN report status - resets sts_kirim_kppn and tgkirim_kppn for a KPPN,
 * and also resets sts_kirim_kanwil for the entire Kanwil in that period.
 */
export const resetLaporanKppn = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan, kdkppn } = req.body as any;
    const user = (req as any).user;

    if (!triwulan || !kdkppn) {
      return res.status(400).json({
        success: false,
        message: "Triwulan dan KDKPPN wajib diisi",
      });
    }

    // RBAC: Only Kanwil users (or higher) can reset
    const userRole = String(user.role || "").toLowerCase();
    const isKanwil =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");
    const isDirPa = userRole === "direktorat_pa" || userRole === "admin" || userRole === "1";

    if (!isKanwil && !isDirPa) {
      return res.status(403).json({
        success: false,
        message: "Hanya user Kanwil atau Direktorat yang dapat melakukan pengembalian laporan",
      });
    }

    const schema = "laporan_2023";
    const tahunPadded = String(tahun).padStart(4, "0");
    const triwulanChar = String(triwulan).charAt(0);

    // 1. Reset KPPN status
    const resetKppnSql = `
      UPDATE "${schema}"."monev_kkp"
      SET sts_kirim_kppn = '0', tgkirim_kppn = NULL
      WHERE (TRIM(kdkppn) = :kdkppn OR TRIM(kdkppn) = :kdkppn_unpadded OR TRIM(kdkppn) = :kdkppn_padded)
        AND tahun = :tahun
        AND triwulan = :triwulan
    `;

    await sequelizeMonev.query(resetKppnSql, {
      type: QueryTypes.UPDATE,
      replacements: {
        kdkppn: kdkppn,
        kdkppn_unpadded: kdkppn.replace(/^0+/, ""),
        kdkppn_padded: kdkppn.padStart(3, "0"),
        tahun: tahunPadded,
        triwulan: triwulanChar,
      },
    });

    // 2. Identify the Kanwil for this KPPN to reset Kanwil status as well
    // We get the Kanwil code from the record itself or reference
    const getKanwilSql = `
      SELECT DISTINCT TRIM(kdkanwil) as kdkanwil
      FROM "${schema}"."monev_kkp"
      WHERE (TRIM(kdkppn) = :kdkppn OR TRIM(kdkppn) = :kdkppn_unpadded OR TRIM(kdkppn) = :kdkppn_padded)
        AND tahun = :tahun
        AND triwulan = :triwulan
      LIMIT 1
    `;

    const kanwilResult = await sequelizeMonev.query(getKanwilSql, {
      type: QueryTypes.SELECT,
      replacements: {
        kdkppn: kdkppn,
        kdkppn_unpadded: kdkppn.replace(/^0+/, ""),
        kdkppn_padded: kdkppn.padStart(3, "0"),
        tahun: tahunPadded,
        triwulan: triwulanChar,
      },
    });

    if (kanwilResult && (kanwilResult as any[]).length > 0) {
      const kdkanwil = (kanwilResult as any[])[0].kdkanwil;
      
      // Reset Kanwil status for all records of this kanwil for the given period
      const resetKanwilSql = `
        UPDATE "${schema}"."monev_kkp"
        SET sts_kirim_kanwil = '0', tgkirim_kanwil = NULL
        WHERE (TRIM(kdkanwil) = :kdkanwil OR TRIM(kdkanwil) = :kdkanwil_unpadded OR TRIM(kdkanwil) = :kdkanwil_padded)
          AND tahun = :tahun
          AND triwulan = :triwulan
      `;

      await sequelizeMonev.query(resetKanwilSql, {
        type: QueryTypes.UPDATE,
        replacements: {
          kdkanwil: kdkanwil,
          kdkanwil_unpadded: kdkanwil.replace(/^0+/, ""),
          kdkanwil_padded: kdkanwil.padStart(2, "0"),
          tahun: tahunPadded,
          triwulan: triwulanChar,
        },
      });

      logger.info(
        `[KKP-Reset] User ${user.username} reset status for KPPN ${kdkppn} and Kanwil ${kdkanwil}, tahun ${tahunPadded}, triwulan ${triwulanChar}`
      );
    } else {
      logger.info(
        `[KKP-Reset] User ${user.username} reset status for KPPN ${kdkppn}, tahun ${tahunPadded}, triwulan ${triwulanChar}`
      );
    }

    return res.status(200).json({
      success: true,
      message: "Laporan berhasil dikembalikan ke status 'Belum Kirim'",
    });
  } catch (error: any) {
    logger.error("Error in resetLaporanKppn:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};
