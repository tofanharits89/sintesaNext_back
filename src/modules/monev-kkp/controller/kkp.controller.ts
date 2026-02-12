import { Request, Response } from "express";
import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import logger from "../../../config/logger.js";

export const getKkpKppn = async (req: Request, res: Response) => {
  try {
    const { tahun = "2026", triwulan, kdkppn, kdkanwil } = req.query as any;
    const user = (req as any).user;

    // RBAC: KPPN role can only see their own KPPN data
    let filterKppn = kdkppn;
    if (user.role === "kppn" && user.kdkppn) {
      filterKppn = user.kdkppn;
    }

    // RBAC: Kanwil role can only see their own Kanwil data
    let filterKanwil = kdkanwil;
    if (user.role === "kanwil" && user.kdkanwil) {
      filterKanwil = user.kdkanwil;
    }

    const schema = `monev${tahun}`;
    
    // Explicitly use the 'triwulan' column for filtering
    const triwulanFilterMon = triwulan ? `AND a.triwulan = :triwulan` : "";
    const triwulanFilterRek = triwulan ? `AND b.triwulan = :triwulan` : "";
    
    // Common filters for KPPN and Kanwil
    const kppnFilterMon = filterKppn ? `AND a.kdkppn = :kdkppn` : "";
    const kppnFilterRek = filterKppn ? `AND b.kdkppn = :kdkppn` : "";
    const kanwilFilterMon = filterKanwil ? `AND a.kdkanwil = :kdkanwil` : "";
    const kanwilFilterRek = filterKanwil ? `AND b.kdkanwil = :kdkanwil` : "";

    const sql = `
      WITH monitoring_agg AS (
        SELECT
          TRIM(a.kdsatker) as kdsatker,
          MAX(a.kddept) as kddept,
          MAX(a.nmsatker) as nmsatker,
          MAX(a.kdkppn) as kdkppn,
          MAX(a.kdkanwil) as kdkanwil,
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
        m.kdkanwil,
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
      ORDER BY m.kdsatker;
    `;

    const replacements: any = { triwulan };
    if (filterKppn) replacements.kdkppn = filterKppn;
    if (filterKanwil) replacements.kdkanwil = filterKanwil;

    const data = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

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
