import type { Request, Response } from "express";
import { QueryTypes } from "sequelize";
import ExcelJS from "exceljs";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import logger from "../../../config/logger.js";
import { sendSuccess, sendServerError } from "../../../utils/responseHelpers.js";

/**
 * GET /mbg/realisasi-sp2d?tglAwal=YYYY-MM-DD&tglAkhir=YYYY-MM-DD
 * Tarik data realisasi BGN COA berdasarkan rentang tanggal SP2D.
 * Tabel referensi bersifat dinamis berdasarkan tahun tglAwal.
 */
export const getRealisasiBgnSP2D = async (req: Request, res: Response) => {
  const { tglAwal, tglAkhir } = req.query as { tglAwal?: string; tglAkhir?: string };

  if (!tglAwal || !tglAkhir) {
    return res.status(400).json({
      success: false,
      message: "Parameter tglAwal dan tglAkhir wajib diisi",
    });
  }

  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateRegex.test(tglAwal) || !dateRegex.test(tglAkhir)) {
    return res.status(400).json({
      success: false,
      message: "Format tanggal harus YYYY-MM-DD",
    });
  }

  const year = parseInt(tglAwal.substring(0, 4), 10);
  if (isNaN(year) || year < 2020 || year > 2035) {
    return res.status(400).json({ success: false, message: "Tahun tidak valid" });
  }

  // Tabel realisasi menggunakan tahun penuh (dinamis).
  // Tabel referensi dbref hanya tersedia s.d. tahun tertentu; gunakan tahun terakhir yang ada.
  const REF_MAX_YEAR = 2025;
  const refYear = Math.min(year, REF_MAX_YEAR);
  // 2-digit suffix untuk dipa_soutput (e.g. 2025 -> 25)
  const refYr2 = String(refYear).slice(-2);

  try {
    const sql = `
      SELECT
        a.kddept, b.nmdept,
        a.kdunit, c.nmunit,
        q.kdfungsi, r.nmfungsi,
        q.kdsfung, s.nmsfung,
        a.kdprogram, l.nmprogram,
        a.kdgiat, m.nmgiat,
        a.kdoutput, n.nmoutput,
        a.kdsoutput, aa.ursoutput,
        a.kdakun, p.nmakun,
        a.tglsp2d,
        SUM(a.realisasi) AS realisasi
      FROM monev${year}.a_realisasi_bgn_${year} a
      LEFT JOIN dbref.t_dept_${refYear}    b  ON a.kddept = b.kddept
      LEFT JOIN dbref.t_unit_${refYear}    c  ON a.kddept = c.kddept    AND a.kdunit   = c.kdunit
      LEFT JOIN dbref.t_program_${refYear} l  ON a.kddept = l.kddept    AND a.kdunit   = l.kdunit    AND a.kdprogram = l.kdprogram
      LEFT JOIN dbref.t_giat_${refYear}    m  ON a.kddept = m.kddept    AND a.kdunit   = m.kdunit    AND a.kdprogram = m.kdprogram AND a.kdgiat   = m.kdgiat
      LEFT JOIN dbref.t_output_${refYear}  n  ON a.kddept = n.kddept    AND a.kdunit   = n.kdunit    AND a.kdprogram = n.kdprogram AND a.kdgiat   = n.kdgiat    AND a.kdoutput = n.kdoutput
      LEFT JOIN dbref.dipa_soutput_${refYr2} aa
                                           ON a.kdsatker = aa.kdsatker AND a.kddept   = aa.kddept   AND a.kdunit    = aa.kdunit
                                          AND a.kdprogram = aa.kdprogram AND a.kdgiat = aa.kdgiat   AND a.kdoutput  = aa.kdoutput AND a.kdsoutput = aa.kdsoutput
      LEFT JOIN dbref.t_akun_${refYear}    p  ON a.kdakun  = p.kdakun
      LEFT JOIN dbref.t_giat_${refYear}    q  ON a.kddept  = q.kddept   AND a.kdunit   = q.kdunit    AND a.kdprogram = q.kdprogram AND a.kdgiat   = q.kdgiat
      LEFT JOIN dbref.t_fungsi_${refYear}  r  ON q.kdfungsi = r.kdfungsi
      LEFT JOIN dbref.t_sfung_${refYear}   s  ON q.kdfungsi = s.kdfungsi AND q.kdsfung  = s.kdsfung
      WHERE a.tglsp2d >= :tglAwal AND a.tglsp2d <= :tglAkhir
      GROUP BY
        a.kddept, b.nmdept,
        a.kdunit, c.nmunit,
        q.kdfungsi, r.nmfungsi,
        q.kdsfung, s.nmsfung,
        a.kdprogram, l.nmprogram,
        a.kdgiat, m.nmgiat,
        a.kdoutput, n.nmoutput,
        a.kdsoutput, aa.ursoutput,
        a.kdakun, p.nmakun,
        a.tglsp2d
      ORDER BY a.tglsp2d DESC
    `;

    const results = await sequelizeMonev.query<Record<string, unknown>>(sql, {
      replacements: { tglAwal, tglAkhir },
      type: QueryTypes.SELECT,
    });

    logger.info(
      `[MBG SP2D] OK - ${results.length} rows, year=${year}, user=${(req as any).user?.id}`,
    );
    return sendSuccess(res, results, "Success", 200);
  } catch (err: any) {
    logger.error(`[MBG SP2D] Error: ${err.message}`);
    return sendServerError(res, err.message);
  }
};

/**
 * GET /mbg/rekap-lokus?thang=2025
 * Rekap lokus penerima manfaat MBG per kabupaten/kota per bulan.
 */
export const getRekapLokusMBG = async (req: Request, res: Response) => {
  const { thang } = req.query as { thang?: string };

  if (!thang) {
    return res.status(400).json({ success: false, message: "Parameter thang wajib diisi" });
  }

  const year = parseInt(thang, 10);
  if (isNaN(year) || year < 2020 || year > 2035) {
    return res.status(400).json({ success: false, message: "Tahun tidak valid" });
  }

  try {
    const results = await sequelizeMonev.query<Record<string, unknown>>(
      `SELECT
        thang, kdprov, kdkanwil, prov, kdkabkota, nmkabkota,
        "Januari", "Februari", "Maret", "April", "Mei", "Juni",
        "Juli", "Agustus", "September", "Oktober", "November", "Desember",
        "Total_Tahunan", regional
      FROM data_bgn_2025.lokus_mbg_rekap
      WHERE thang = :thang
      ORDER BY regional, kdprov, kdkabkota`,
      { replacements: { thang: year.toString() }, type: QueryTypes.SELECT },
    );

    logger.info(
      `[MBG Rekap Lokus] OK - ${results.length} rows, thang=${year}, user=${(req as any).user?.id}`,
    );
    return sendSuccess(res, results, "Success", 200);
  } catch (err: any) {
    logger.error(`[MBG Rekap Lokus] Error: ${err.message}`);
    return sendServerError(res, err.message);
  }
};

// Whitelist to prevent SQL injection
const ALLOWED_UNDUH_TABLES = new Set([
  "a_mbg_sppg_2025",
  "a_mbg_petugas_2025",
  "a_mbg_supplier_2025",
  "a_mbg_kelompok_2025",
  "a_mbg_penerima_2025",
  "a_mbg_mitra_2025",
  "a_mbg_sppg_2026",
  "a_mbg_petugas_2026",
  "a_mbg_supplier_2026",
  "a_mbg_kelompok_2026",
  "a_mbg_penerima_2026",
  "a_mbg_mitra_2026",
]);

/**
 * GET /mbg/unduh-data?tabel=a_mbg_sppg_2026&dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD
 * Download aggregate MBG data by category table with optional date range filter.
 */
export const getUnduhDataMBG = async (req: Request, res: Response) => {
  const { tabel, dateFrom, dateTo, preview, export: exportType } = req.query as {
    tabel?: string;
    dateFrom?: string;
    dateTo?: string;
    preview?: string;
    export?: string;
  };

  if (!tabel) {
    return res.status(400).json({ success: false, message: "Parameter 'tabel' wajib diisi" });
  }

  if (!ALLOWED_UNDUH_TABLES.has(tabel)) {
    return res.status(400).json({ success: false, message: `Tabel tidak diizinkan: ${tabel}` });
  }

  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (dateFrom && !dateRegex.test(dateFrom)) {
    return res.status(400).json({ success: false, message: "Format dateFrom harus YYYY-MM-DD" });
  }
  if (dateTo && !dateRegex.test(dateTo)) {
    return res.status(400).json({ success: false, message: "Format dateTo harus YYYY-MM-DD" });
  }

  try {
    const replacements: Record<string, string | number> = {};
    let whereSql = "";
    if (dateFrom && dateTo) {
      whereSql = " WHERE tgtarik BETWEEN :dateFrom AND :dateTo";
      replacements.dateFrom = dateFrom;
      replacements.dateTo = dateTo;
    } else if (dateFrom) {
      whereSql = " WHERE tgtarik >= :dateFrom";
      replacements.dateFrom = dateFrom;
    } else if (dateTo) {
      whereSql = " WHERE tgtarik <= :dateTo";
      replacements.dateTo = dateTo;
    }

    // If it's a preview request, fetch only 100 rows
    if (preview === "true") {
      const sql = `SELECT * FROM data_bgn_2025.${tabel}${whereSql} LIMIT 100`;
      const rows = await sequelizeMonev.query(sql, {
        replacements,
        type: QueryTypes.SELECT,
      });

      logger.info(
        `[MBG Unduh Data Preview] OK - ${rows.length} rows, tabel=${tabel}, user=${(req as any).user?.id}`,
      );
      return sendSuccess(res, rows as any, "Success", 200);
    }

    // If it's an excel export request, stream it!
    if (exportType === "excel") {
      // 1. Get the columns from a LIMIT 1 query
      const sampleRow = await sequelizeMonev.query(`
        SELECT * FROM data_bgn_2025.${tabel} LIMIT 1
      `, { type: QueryTypes.SELECT }) as Record<string, any>[];

      const columns = sampleRow.length > 0 ? Object.keys(sampleRow[0]) : [];

      // 2. Set response headers for Excel streaming
      res.setHeader("x-no-compression", "1");
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="mbg-${tabel.replace(/_/g, "-")}-${new Date().toISOString().slice(0, 10)}.xlsx"`
      );
      res.setHeader("Cache-Control", "no-cache");

      // 3. Create ExcelJS streaming workbook writer directly to response
      const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
        stream: res,
        useStyles: true,
        useSharedStrings: false,
      });

      const worksheet = workbook.addWorksheet("Data MBG", {
        views: [{ state: "frozen" as const, ySplit: 1 }],
      });

      if (columns.length > 0) {
        worksheet.columns = columns.map((col) => ({
          header: col.toUpperCase(),
          key: col,
          width: 15,
        }));

        const headerRow = worksheet.getRow(1);
        headerRow.font = { bold: true };
        headerRow.alignment = { horizontal: "center", vertical: "middle" };
        headerRow.eachCell((cell) => {
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFE2E8F0" },
          };
          cell.border = {
            bottom: { style: "thin", color: { argb: "FF94A3B8" } },
          };
        });
        headerRow.commit();

        // 4. Query in pages/chunks and write directly to worksheet (NO ORDER BY to prevent slow sort on 1.3M rows)
        let offset = 0;
        const batchSize = 100000; // Efficient chunk size
        let hasMore = true;

        const baseSql = `SELECT * FROM data_bgn_2025.${tabel}${whereSql}`;

        while (hasMore) {
          const rows = await sequelizeMonev.query(
            `${baseSql} LIMIT :limit OFFSET :offset`,
            {
              replacements: { ...replacements, limit: batchSize, offset },
              type: QueryTypes.SELECT,
            }
          ) as Record<string, any>[];

          if (rows.length === 0) {
            break;
          }

          for (const row of rows) {
            const values = columns.map((c) => {
              const val = row[c];
              if (val === null || val === undefined) return null;
              if (typeof val === "string" && val.trim() !== "" && !isNaN(Number(val))) {
                return Number(val);
              }
              return val;
            });
            worksheet.addRow(values).commit();
          }

          offset += batchSize;
          if (rows.length < batchSize) {
            hasMore = false;
          }
        }
      }

      worksheet.commit();
      await workbook.commit();
      logger.info(
        `[MBG Unduh Data Excel] OK - tabel=${tabel}, user=${(req as any).user?.id}`,
      );
      return;
    }

    // Default legacy/fallback: limit to 1000 to prevent server crashes
    const sql = `SELECT * FROM data_bgn_2025.${tabel}${whereSql} LIMIT 1000`;
    const rows = await sequelizeMonev.query(sql, {
      replacements,
      type: QueryTypes.SELECT,
    });

    logger.info(
      `[MBG Unduh Data Default] OK - ${rows.length} rows, tabel=${tabel}, user=${(req as any).user?.id}`,
    );
    return sendSuccess(res, rows as any, "Success", 200);
  } catch (err: any) {
    logger.error(`[MBG Unduh Data] Error: ${err.message}`);
    if (res.headersSent) {
      if (!res.writableEnded) {
        res.end();
      }
      return;
    }
    return sendServerError(res, err.message);
  }
};
