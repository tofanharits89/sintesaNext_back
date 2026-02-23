import fs from "fs";
import path from "path";
import { Request, Response } from "express";
import { QueryTypes } from "sequelize";
import logger from "../../../config/logger.js";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

const WEEKLY_TABLE = "laporan_2023.data_weekly";
const uploadDirResolved = path.resolve(process.cwd(), "uploads", "weekly-report");
const uploadDirLegacyResolved = path.resolve("D:/UploadWeeklyReport");

type WeeklyReportRow = {
  id: number;
  tahun: string | null;
  periode: string | null;
  bulan: string | null;
  tglawal: string | null;
  tglakhir: string | null;
  keterangan: string | null;
  fileupload: string | null;
  nmbulan: string | null;
};

type LaporanPeriode = "mingguan" | "bulanan";

const ID_MONTH_NAMES = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

const firstExistingFile = (paths: string[]): string | null => {
  for (const candidate of paths) {
    if (!candidate) continue;
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // Continue checking next candidate path.
    }
  }
  return null;
};

const resolveWeeklyFilePath = (fileValue: string): string | null => {
  const trimmed = (fileValue || "").toString().trim();
  if (!trimmed) return null;

  const basename = path.basename(trimmed);
  const directCandidates = [
    trimmed,
    !path.isAbsolute(trimmed) ? path.resolve(process.cwd(), trimmed) : "",
  ].filter(Boolean) as string[];

  const joinedCandidates = [
    path.join(uploadDirResolved, basename),
    path.join(uploadDirLegacyResolved, basename),
  ];

  return firstExistingFile([...directCandidates, ...joinedCandidates]);
};

const parseDateInput = (value: string): Date | null => {
  const trimmed = (value || "").trim();
  if (!trimmed) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);

  if (Number.isNaN(parsed.getTime())) return null;
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }

  return parsed;
};

const normalizePeriode = (value: string): LaporanPeriode | null => {
  const normalized = (value || "").toString().trim().toLowerCase();
  if (normalized === "mingguan" || normalized === "bulanan") {
    return normalized;
  }
  return null;
};

const parseMonthCode = (value: string): number | null => {
  const trimmed = (value || "").toString().trim();
  if (!/^\d{2}$/.test(trimmed)) return null;
  const month = Number(trimmed);
  if (month < 1 || month > 12) return null;
  return month;
};

const toYmd = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const getWeeklyReports = async (
  req: Request,
  res: Response,
): Promise<Response> => {
  try {
    const periodeParam = String(req.query?.periode || "").trim();
    const normalizedPeriode = periodeParam
      ? normalizePeriode(periodeParam)
      : null;

    if (periodeParam && !normalizedPeriode) {
      return res.status(400).json({
        success: false,
        message: "Query periode hanya boleh 'mingguan' atau 'bulanan'.",
      });
    }

    const whereSql = normalizedPeriode
      ? `WHERE LOWER(TRIM(periode)) = :periode`
      : "";

    const sql = `
      SELECT
        id,
        tahun,
        periode,
        bulan,
        tglawal,
        tglakhir,
        keterangan,
        file AS fileupload,
        nmbulan
      FROM ${WEEKLY_TABLE}
      ${whereSql}
      ORDER BY id DESC
    `;

    const rows = await sequelizeMonev.query<WeeklyReportRow>(sql, {
      type: QueryTypes.SELECT,
      replacements: normalizedPeriode ? { periode: normalizedPeriode } : undefined,
    });

    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching weekly reports: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const createWeeklyReport = async (
  req: Request,
  res: Response,
): Promise<Response> => {
  try {
    const tahun = String(req.body?.tahun || "").trim();
    const periodeBody = String(req.body?.periode || "").trim();
    const tglawalRaw = String(req.body?.tglawal || "").trim();
    const tglakhirRaw = String(req.body?.tglakhir || "").trim();
    const bulanRaw = String(req.body?.bulan || "").trim();
    const keterangan = String(req.body?.keterangan || "").trim();
    const uploadedFile = req.file as Express.Multer.File | undefined;
    const normalizedPeriode =
      normalizePeriode(periodeBody) || ("mingguan" as LaporanPeriode);

    if (!tahun || !/^\d{4}$/.test(tahun)) {
      return res
        .status(400)
        .json({ success: false, message: "Field tahun wajib 4 digit." });
    }
    if (!keterangan) {
      return res
        .status(400)
        .json({ success: false, message: "Field keterangan wajib diisi." });
    }
    if (!uploadedFile?.filename) {
      return res
        .status(400)
        .json({ success: false, message: "File upload wajib diisi." });
    }

    let periode: LaporanPeriode = normalizedPeriode;
    let bulan = "";
    let nmbulan = "";
    let tglawal: Date | null = null;
    let tglakhir: Date | null = null;

    if (periode === "mingguan") {
      tglawal = parseDateInput(tglawalRaw);
      tglakhir = parseDateInput(tglakhirRaw);

      if (!tglawal || !tglakhir) {
        return res.status(400).json({
          success: false,
          message: "Field tanggal awal dan tanggal akhir wajib valid.",
        });
      }
      if (tglakhir < tglawal) {
        return res.status(400).json({
          success: false,
          message: "Tanggal akhir tidak boleh lebih kecil dari tanggal awal.",
        });
      }

      bulan = String(tglawal.getMonth() + 1).padStart(2, "0");
      nmbulan = ID_MONTH_NAMES[tglawal.getMonth()] || "";
    } else {
      const parsedMonth = parseMonthCode(bulanRaw);
      if (!parsedMonth) {
        return res.status(400).json({
          success: false,
          message: "Field bulan wajib format 01-12 untuk periode bulanan.",
        });
      }

      const monthCode = String(parsedMonth).padStart(2, "0");
      const monthIndex = parsedMonth - 1;
      const yearNumber = Number(tahun);

      tglawal = new Date(yearNumber, monthIndex, 1);
      tglakhir = new Date(yearNumber, monthIndex + 1, 0);
      bulan = monthCode;
      nmbulan = ID_MONTH_NAMES[monthIndex] || "";
    }

    const fileupload = uploadedFile.filename;

    const insertSql = `
      INSERT INTO ${WEEKLY_TABLE} (
        tahun,
        periode,
        bulan,
        tglawal,
        tglakhir,
        keterangan,
        file,
        nmbulan
      )
      VALUES (
        :tahun,
        :periode,
        :bulan,
        :tglawal,
        :tglakhir,
        :keterangan,
        :fileupload,
        :nmbulan
      )
      RETURNING
        id,
        tahun,
        periode,
        bulan,
        tglawal,
        tglakhir,
        keterangan,
        file AS fileupload,
        nmbulan
    `;

    const inserted = await sequelizeMonev.query<WeeklyReportRow>(insertSql, {
      type: QueryTypes.SELECT,
      replacements: {
        tahun,
        periode,
        bulan,
        tglawal: toYmd(tglawal),
        tglakhir: toYmd(tglakhir),
        keterangan,
        fileupload,
        nmbulan,
      },
    });

    return res.status(201).json({
      success: true,
      message: "Weekly report berhasil disimpan.",
      data: inserted?.[0] ?? null,
    });
  } catch (error: any) {
    logger.error(`Error creating weekly report: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const getWeeklyReportFile = async (
  req: Request,
  res: Response,
): Promise<Response> => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, message: "Invalid id" });
    }

    const sql = `
      SELECT
        id,
        file AS fileupload
      FROM ${WEEKLY_TABLE}
      WHERE id = :id
      LIMIT 1
    `;

    const rows = await sequelizeMonev.query<Pick<WeeklyReportRow, "id" | "fileupload">>(sql, {
      type: QueryTypes.SELECT,
      replacements: { id },
    });

    const row = rows?.[0];
    if (!row?.fileupload) {
      return res
        .status(404)
        .json({ success: false, message: "Data file tidak ditemukan" });
    }

    const resolvedPath = resolveWeeklyFilePath(row.fileupload);
    if (!resolvedPath) {
      logger.warn("Weekly report file not found on disk", {
        id,
        file: row.fileupload,
        uploadDirResolved,
      });
      return res
        .status(404)
        .json({ success: false, message: "File tidak ditemukan" });
    }

    res.download(resolvedPath, row.fileupload);
    return res;
  } catch (error: any) {
    logger.error(`Error downloading weekly report file: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};
