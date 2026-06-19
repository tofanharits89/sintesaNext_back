import { Request, Response, NextFunction } from "express";
import { QueryTypes } from "sequelize";
import logger from '../../../config/logger.js';
import sequelizeMonev from '../../../config/sequelizeMonev.js';
import NodeCache from "node-cache";
import fs from "fs";
import path from "path";

// Initialize cache with 5 minute default TTL
const cache = new NodeCache({ stdTTL: 300 });
const TKD_SCHEMA = process.env.TKD_SCHEMA || "tkd";
const tkdTable = (name: string, year?: string | number) => {
  const y = year ? Number(year) : new Date().getFullYear();
  const schema = y >= 2025 ? "tkd25" : TKD_SCHEMA;
  return `${schema}.${name}`;
};

// Type definitions
interface DauTransaksiQuery {
  thang?: string;
  kdkppn?: string;
  kdpemda?: string;
  page?: string;
  limit?: string;
}

interface DauDetailTransaksiBody {
  thang: string;
  kdkppn: string;
  kdpemda: string;
  jan?: number;
  peb?: number;
  mar?: number;
  apr?: number;
  mei?: number;
  jun?: number;
  jul?: number;
  ags?: number;
  sep?: number;
  okt?: number;
  nov?: number;
  des?: number;
}

interface KmkBody {
  no_kmk: string;
  thang: string;
  tgl_kmk?: string;
  jenis?: string;
  kriteria?: string;
  uraian?: string;
  kdkppn?: string;
  kdpemda?: string;
  jan?: number;
  peb?: number;
  mar?: number;
  apr?: number;
  mei?: number;
  jun?: number;
  jul?: number;
  ags?: number;
  sep?: number;
  okt?: number;
  nov?: number;
  des?: number;
  // Jenis 3 (Cabut Penundaan) specific fields
  thangcabut?: string;
  no_kmkcabut?: string;
  tglcabut?: string;
  uraiancabut?: string;
  status_cabut?: string;
  no_kmk_penundaan?: string;
}

interface UploadLaporanKppnRow {
  id: number;
  tahun: string | null;
  kdkppn: string | null;
  nmkppn: string | null;
  jenis: string | null;
  nmjenis: string | null;
  periode: string | null;
  nmperiode: string | null;
  subperiode: string | null;
  nmsubperiode: string | null;
  periode_label: string | null;
  uraian: string | null;
  waktu_upload: string | null;
  file: string | null;
  fileasli: string | null;
  filename: string | null;
  tipe: string | null;
  ukuran: string | null;
}

interface UploadLaporanKanwilRow {
  id: number;
  tahun: string | null;
  kdkanwil: string | null;
  nmkanwil: string | null;
  jenis: string | null;
  nmjenis: string | null;
  periode: string | null;
  nmperiode: string | null;
  uraian: string | null;
  waktu_upload: string | null;
  file: string | null;
  fileasli: string | null;
  filename: string | null;
  tipe: string | null;
  ukuran: string | null;
}

interface ProyeksiTkdQuery {
  thang?: string;
  periode?: string;
  kdkppn?: string;
  kdsatker?: string;
  jenis_tkd?: string;
  keperluan?: string;
  limit?: string;
  offset?: string;
  page?: string;
}

interface ProyeksiTkdRefSatkerQuery {
  kdkppn?: string;
}

interface UploadLaporanRefKanwilRow {
  kdkanwil: string | null;
  nmkanwil: string | null;
}

const uploadDir = "./uploads/UploadKPPN";
const uploadDirResolved = path.resolve(process.cwd(), "uploads", "UploadKPPN");
const uploadDirLegacyResolved = path.resolve("G:/UploadKPPN");
const uploadKanwilDir = "./uploads/UploadKanwil";
const uploadKanwilDirResolved = path.resolve(process.cwd(), "uploads", "UploadKanwil");
const uploadKanwilDirLegacyResolved = path.resolve("G:/UploadKanwil");

const firstExistingFile = (paths: string[]): string | null => {
  for (const p of paths) {
    if (!p) continue;
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    } catch {
      // Continue checking next candidate path.
    }
  }
  return null;
};

const resolveUploadKppnFilePath = (
  row: Pick<UploadLaporanKppnRow, "file" | "filename" | "fileasli">
): string | null => {
  const fileValue = (row.file || "").toString().trim();
  const filename = (row.filename || "").toString().trim();
  const fileAsli = (row.fileasli || "").toString().trim();
  const baseFromFile = fileValue ? path.basename(fileValue) : "";
  const names = [filename, baseFromFile, fileAsli].filter(Boolean);

  const directCandidates = [
    fileValue,
    fileValue && !path.isAbsolute(fileValue) ? path.resolve(process.cwd(), fileValue) : "",
  ].filter(Boolean) as string[];

  const joinedCandidates: string[] = [];
  for (const name of names) {
    joinedCandidates.push(path.join(uploadDirResolved, name));
    joinedCandidates.push(path.join(uploadDirLegacyResolved, name));
  }

  return firstExistingFile([...directCandidates, ...joinedCandidates]);
};

const resolveUploadKanwilFilePath = (
  row: Pick<UploadLaporanKanwilRow, "file" | "filename" | "fileasli">
): string | null => {
  const fileValue = (row.file || "").toString().trim();
  const filename = (row.filename || "").toString().trim();
  const fileAsli = (row.fileasli || "").toString().trim();
  const baseFromFile = fileValue ? path.basename(fileValue) : "";
  const names = [filename, baseFromFile, fileAsli].filter(Boolean);

  const directCandidates = [
    fileValue,
    fileValue && !path.isAbsolute(fileValue) ? path.resolve(process.cwd(), fileValue) : "",
  ].filter(Boolean) as string[];

  const joinedCandidates: string[] = [];
  for (const name of names) {
    joinedCandidates.push(path.join(uploadKanwilDirResolved, name));
    joinedCandidates.push(path.join(uploadKanwilDirLegacyResolved, name));
  }

  return firstExistingFile([...directCandidates, ...joinedCandidates]);
};

/**
 * Get proyeksi TKD list with filtering and pagination
 */
export const getProyeksiTkdList = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const user = (req as any).user || {};
    const userRole = String(user.role || "").toLowerCase();
    const isKppnUser = userRole === "kppn" || userRole === "3";
    const isKanwilUser =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");

    const {
      thang = "",
      periode = "",
      kdkppn = "",
      kdsatker = "",
      jenis_tkd = "",
      keperluan = "",
      limit: limitParam = "30",
      offset: offsetParam = "",
      page: pageParam = "",
    } = req.query as ProyeksiTkdQuery;

    const parsedLimit = Number.parseInt(limitParam, 10);
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 200) : 30;

    const parsedOffset = Number.parseInt(offsetParam, 10);
    const parsedPage = Number.parseInt(pageParam, 10);
    const offset =
      Number.isFinite(parsedOffset) && parsedOffset >= 0
        ? parsedOffset
        : Number.isFinite(parsedPage) && parsedPage > 0
          ? (parsedPage - 1) * limit
          : 0;

    const normalizedFromQuery = {
      thang: thang.toString().trim(),
      periode: periode.toString().trim(),
      kdkppn: kdkppn.toString().trim(),
      kdsatker: kdsatker.toString().trim(),
      jenis_tkd: jenis_tkd.toString().trim(),
      keperluan: keperluan.toString().trim(),
    };

    const effectiveKdkppn = isKppnUser
      ? String(user.kdkppn || "").trim()
      : normalizedFromQuery.kdkppn;
    const effectiveKdkanwil = isKanwilUser
      ? String(user.kdkanwil || "").trim()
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

    const normalized = {
      ...normalizedFromQuery,
      kdkppn: effectiveKdkppn,
    };

    const whereParts: string[] = [];
    const replacements: Record<string, any> = { limit, offset };

    if (normalized.thang) {
      whereParts.push("TRIM(a.thang) = :thang");
      replacements.thang = normalized.thang;
    }
    if (normalized.periode) {
      whereParts.push("TRIM(a.periode) = :periode");
      replacements.periode = normalized.periode;
    }
    if (normalized.kdkppn) {
      whereParts.push("TRIM(a.kdkppn) = :kdkppn");
      replacements.kdkppn = normalized.kdkppn;
    }
    if (effectiveKdkanwil) {
      whereParts.push("TRIM(b.kdkanwil) = :rbac_kdkanwil");
      replacements.rbac_kdkanwil = effectiveKdkanwil;
    }
    if (normalized.kdsatker) {
      whereParts.push("TRIM(a.kdsatker) = :kdsatker");
      replacements.kdsatker = normalized.kdsatker;
    }
    if (normalized.jenis_tkd) {
      whereParts.push("TRIM(a.jenis_tkd) = :jenis_tkd");
      replacements.jenis_tkd = normalized.jenis_tkd;
    }
    if (normalized.keperluan) {
      whereParts.push("TRIM(a.keperluan) = :keperluan");
      replacements.keperluan = normalized.keperluan;
    }

    const whereSql = whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "";

    const sql = `
      SELECT
        a.id,
        a.keperluan,
        a.thang,
        a.periode,
        a.kdkppn,
        b.nmkppn,
        a.kdsatker,
        c.nmsatker,
        a.jenis_tkd,
        z.nmjenis,
        a."updatedAt" AS "updatedAt",
        a.jan, a.real_jan, a.dev_jan,
        a.feb, a.real_feb, a.dev_feb,
        a.mar, a.real_mar, a.dev_mar,
        a.apr, a.real_apr, a.dev_apr,
        a.mei, a.real_mei, a.dev_mei,
        a.jun, a.real_jun, a.dev_jun,
        a.jul, a.real_jul, a.dev_jul,
        a.ags, a.real_ags, a.dev_ags,
        a.sep, a.real_sep, a.dev_sep,
        a.okt, a.real_okt, a.dev_okt,
        a.nov, a.real_nov, a.dev_nov,
        a.des, a.real_des, a.dev_des,
        a.keterangan
      FROM ${tkdTable("proyeksi", normalized.thang)} a
      LEFT JOIN dbref.t_kppn_2024 b ON TRIM(a.kdkppn) = TRIM(b.kdkppn)
      LEFT JOIN dbref.t_satker_2024 c ON TRIM(a.kdsatker) = TRIM(c.kdsatker)
      LEFT JOIN ${tkdTable("jenis_tkd", normalized.thang)} z ON TRIM(a.jenis_tkd) = TRIM(z.jenis)
      ${whereSql}
      ORDER BY a."updatedAt", a.kdkppn DESC
      LIMIT :limit OFFSET :offset
    `;

    logger.info("Executing proyeksi TKD query", {
      ...normalized,
      roleScope: userRole || undefined,
      rbac_kdkanwil: effectiveKdkanwil || undefined,
      limit,
      offset,
    });

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    const countSql = `
      SELECT COUNT(*)::int AS total
      FROM ${tkdTable("proyeksi", normalized.thang)} a
      LEFT JOIN dbref.t_kppn_2024 b ON TRIM(a.kdkppn) = TRIM(b.kdkppn)
      ${whereSql}
    `;
    const countRows = await sequelizeMonev.query<{ total: number }>(countSql, {
      type: QueryTypes.SELECT,
      replacements,
    });
    const total = Number(countRows?.[0]?.total || 0);
    const currentPage = Math.floor(offset / limit) + 1;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const hasNext = offset + rows.length < total;
    const hasPrev = offset > 0;

    return res.json({
      success: true,
      data: rows,
      pagination: {
        total,
        limit,
        offset,
        currentPage,
        totalPages,
        hasPrev,
        hasNext,
      },
    });
  } catch (error: any) {
    logger.error(`Error fetching proyeksi TKD list: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get reference KPPN options for Proyeksi TKD modal
 */
export const getProyeksiTkdRefKppnOptions = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const user = (req as any).user || {};
    const userRole = String(user.role || "").toLowerCase();
    const isKppnUser = userRole === "kppn" || userRole === "3";
    const isKanwilUser =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");

    const effectiveKdkppn = isKppnUser
      ? String(user.kdkppn || "").trim()
      : "";
    const effectiveKdkanwil = isKanwilUser
      ? String(user.kdkanwil || "").trim()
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

    const cacheKey = `proyeksi_tkd_ref_kppn_${effectiveKdkppn || "all"}_${effectiveKdkanwil || "all"}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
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

    cache.set(cacheKey, rows, 3600);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching proyeksi TKD KPPN options: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get reference Satker options for Proyeksi TKD modal
 */
export const getProyeksiTkdRefSatkerOptions = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const user = (req as any).user || {};
    const userRole = String(user.role || "").toLowerCase();
    const isKppnUser = userRole === "kppn" || userRole === "3";
    const isKanwilUser =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");

    const { kdkppn = "" } = req.query as ProyeksiTkdRefSatkerQuery;
    const normalizedQueryKdkppn = String(kdkppn || "").trim();

    const effectiveKdkppn = isKppnUser
      ? String(user.kdkppn || "").trim()
      : normalizedQueryKdkppn;
    const effectiveKdkanwil = isKanwilUser
      ? String(user.kdkanwil || "").trim()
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

    const cacheKey = `proyeksi_tkd_ref_satker_${effectiveKdkppn || "all"}_${effectiveKdkanwil || "all"}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    const whereParts: string[] = [`TRIM(a.kdsatker) <> ''`];
    const replacements: Record<string, any> = {};

    if (effectiveKdkppn) {
      whereParts.push("TRIM(a.kdkppn) = :kdkppn");
      replacements.kdkppn = effectiveKdkppn;
    }
    if (effectiveKdkanwil) {
      whereParts.push("TRIM(b.kdkanwil) = :kdkanwil");
      replacements.kdkanwil = effectiveKdkanwil;
    }

    const whereSql = `WHERE ${whereParts.join(" AND ")}`;

    const sql = `
      SELECT DISTINCT
        TRIM(a.kdsatker) AS kdsatker,
        TRIM(a.nmsatker) AS nmsatker,
        TRIM(a.kdkppn) AS kdkppn,
        TRIM(b.nmkppn) AS nmkppn
      FROM dbref.t_satker_2024 a
      LEFT JOIN dbref.t_kppn_2024 b ON TRIM(a.kdkppn) = TRIM(b.kdkppn)
      ${whereSql}
      ORDER BY TRIM(a.kdsatker)
    `;

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    cache.set(cacheKey, rows, 3600);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching proyeksi TKD Satker options: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get reference Kanwil options for Upload Laporan modal
 */
export const getUploadLaporanRefKanwilOptions = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const user = (req as any).user || {};
    const userRole = String(user.role || "").toLowerCase();
    const isKppnUser = userRole === "kppn" || userRole === "3";
    const isKanwilUser =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");

    const scopedKdkanwil =
      isKppnUser || isKanwilUser ? String(user.kdkanwil || "").trim() : "";

    if ((isKppnUser || isKanwilUser) && !scopedKdkanwil) {
      return res.status(403).json({
        success: false,
        message: "User account configuration error: kdkanwil is not set.",
      });
    }

    const cacheKey = `upload_laporan_ref_kanwil_${scopedKdkanwil || "all"}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    const whereParts: string[] = [
      `TRIM(a.kdkanwil) <> ''`,
      `COALESCE(TRIM(a.nmkanwil), '') <> ''`,
    ];
    const replacements: Record<string, any> = {};

    if (scopedKdkanwil) {
      whereParts.push("TRIM(a.kdkanwil) = :kdkanwil");
      replacements.kdkanwil = scopedKdkanwil;
    }

    const sql = `
      SELECT DISTINCT
        TRIM(a.kdkanwil) AS kdkanwil,
        TRIM(a.nmkanwil) AS nmkanwil
      FROM dbref.t_kanwil_2024 a
      WHERE ${whereParts.join(" AND ")}
      ORDER BY TRIM(a.kdkanwil)
    `;

    const rows = await sequelizeMonev.query<UploadLaporanRefKanwilRow>(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    cache.set(cacheKey, rows, 3600);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching upload laporan Kanwil options: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get Pencabutan Penundaan options for jenis=3 dropdown.
 *
 * Data model:
 *  - ref_kmk_penundaan (B): holds kdkppn/kdpemda/no_kmk and monthly amounts. Can exist in any year's schema.
 *  - ref_kmk_dau jenis='2' row (A): the penundaan master record (tgl_kmk, uraian). Matched by no_kmk only.
 *  - ref_kmk_dau jenis='3' row (C): the pencabutan record (no_kmkcabut, tglcabut). Same no_kmk.
 *
 * Critical: penundaan data from prior years (e.g. 2024 in `tkd` schema) must be visible when
 * the current transaction is in 2026 (`tkd25` schema). So we search ALL known schemas by UNION.
 */
export const getPencabutanPenundaanOptions = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { kdkppn, kdpemda, kriteria, thang } = req.query as {
      kdkppn?: string;
      kdpemda?: string;
      kriteria?: string;
      thang?: string;
    };

    if (!kdkppn || !kdpemda) {
      return res.status(400).json({ success: false, message: "kdkppn and kdpemda are required" });
    }

    const monthCols = ["jan","peb","mar","apr","mei","jun","jul","ags","sep","okt","nov","des"];

    const buildSchemaQuery = (schema: string) => {
      const monthSelects = monthCols.map((m, idx) => {
        const monthNum = idx + 1;
        return `CASE WHEN C.tglcabut IS NOT NULL AND EXTRACT(MONTH FROM C.tglcabut) < ${monthNum} THEN 0 ELSE COALESCE(B.${m}, 0) END AS ${m}`;
      }).join(",\n          ");

      const whereParts: string[] = [
        "TRIM(B.kdkppn) = :kdkppn",
        "TRIM(B.kdpemda) = :kdpemda",
        "TRIM(CAST(B.jenis AS TEXT)) = '2'",
      ];
      if (kriteria) {
        whereParts.push("TRIM(CAST(B.kriteria AS TEXT)) = :kriteria");
      }

      return `
        SELECT
          A.id,
          TRIM(B.no_kmk)                    AS no_kmk,
          A.tgl_kmk,
          C.tglcabut,
          TRIM(C.no_kmkcabut)               AS no_kmkcabut,
          EXTRACT(MONTH FROM C.tglcabut)    AS bulancabut,
          TRIM(CAST(B.jenis AS TEXT))        AS jenis,
          TRIM(CAST(B.kriteria AS TEXT))     AS kriteria,
          TRIM(A.uraian)                    AS uraian,
          TRIM(B.kdkppn)                    AS kdkppn,
          TRIM(B.kdpemda)                   AS kdpemda,
          ${monthSelects}
        FROM ${schema}.ref_kmk_penundaan B
        LEFT JOIN ${schema}.ref_kmk_dau A
          ON  TRIM(A.no_kmk) = TRIM(B.no_kmk)
          AND TRIM(CAST(A.jenis AS TEXT)) = '2'
        LEFT JOIN ${schema}.ref_kmk_dau C
          ON  TRIM(C.no_kmk) = TRIM(B.no_kmk)
          AND TRIM(CAST(C.jenis AS TEXT)) = '3'
        WHERE ${whereParts.join(" AND ")}
      `;
    };

    // Search across all schemas: tkd25 (2025+) and tkd (prior years)
    // De-duplicate by no_kmk in case the same entry exists in both schemas.
    const TKD_SCHEMA_LEGACY = process.env.TKD_SCHEMA || "tkd";
    const schemas = ["tkd25", TKD_SCHEMA_LEGACY].filter((s, i, arr) => arr.indexOf(s) === i);
    const unionSql = schemas.map(buildSchemaQuery).join("\n        UNION\n        ");

    const sql = `
      SELECT DISTINCT ON (no_kmk) *
      FROM (${unionSql}) combined
      ORDER BY no_kmk, tgl_kmk DESC NULLS LAST
    `;

    const replacements: Record<string, any> = {
      kdkppn: kdkppn.trim(),
      kdpemda: kdpemda.trim(),
    };
    if (kriteria) replacements.kriteria = kriteria.trim();

    logger.info("Executing getPencabutanPenundaanOptions (cross-schema)", { kdkppn, kdpemda, kriteria, thang });

    const rows = await sequelizeMonev.query(sql, { type: QueryTypes.SELECT, replacements });
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching pencabutan penundaan options: ${error.message}`, { stack: error.stack });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get DAU Transaksi with pagination and filtering
 */
export const getDauTransaksi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    // Original JS behavior: optional filters over M_TRANSAKSI joined to ALOKASI_BULANAN_LIST and DETAIL_KMK_DAU
    const thang = Number((req.query as any)?.thang ?? (req.query as any)?.tahun);
    const kppn = ((req.query as any)?.kppn ?? (req.query as any)?.kdkppn ?? "").toString().trim();
    const kabkota = ((req.query as any)?.kabkota ?? (req.query as any)?.kdpemda ?? "").toString().trim();
    const bulan = (req.query as any)?.bulan !== undefined ? Number((req.query as any)?.bulan) : undefined;

    const formattedBulan = Number.isFinite(bulan) ? String(bulan).padStart(2, '0') : null;
    const cacheKey = `dau_transaksi_${Number.isFinite(thang) ? thang : 'all'}_${kppn || 'all'}_${kabkota || 'all'}_${formattedBulan || 'all'}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      logger.info("Returning cached data for key:", cacheKey);
      return res.json({ success: true, data: cached });
    }

    const whereClauses: string[] = [];
    const replacements: Record<string, any> = {};
    // Cast numeric values to strings since PostgreSQL columns are character type
    if (Number.isFinite(thang)) { whereClauses.push("TRIM(A.thang) = :thang"); replacements.thang = String(thang); }
    if (kppn) { whereClauses.push("TRIM(A.kdkppn) = :kppn"); replacements.kppn = kppn; }
    if (kabkota) { whereClauses.push("TRIM(A.kdpemda) = :kabkota"); replacements.kabkota = kabkota; }
    if (formattedBulan) {
      whereClauses.push("TRIM(A.bulan) = :bulan");
      replacements.bulan = formattedBulan;
    }
    const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(" AND ")}` : "";

      
    // The corrected query using actual table names and proper joins
    // IMPORTANT: THANG must be included in all JOIN conditions because the tkd25 schema
    // contains data for multiple years (2025, 2026, etc.), so without THANG in JOINs
    // we get a cross-join across years producing duplicate rows.
    const sql = `
      SELECT
        A.id,
        A.bulan,
        A.thang,
        A.nmbulan,
        TRIM(A.kdkppn) AS kdkppn,
        TRIM(A.nmkppn) AS nmkppn,
        TRIM(A.kdpemda) AS kdpemda,
        TRIM(A.nmpemda) AS nmpemda,
        COALESCE(D.alokasi, 0) AS alokasi,
        COALESCE(SUM_B.total_nilai, 0) AS nilai
      FROM ${tkdTable("m_transaksi", thang)} A
      LEFT JOIN ${tkdTable("alokasi_bulanan_list", thang)} D ON TRIM(A.kdkppn) = TRIM(D.kdkppn) AND TRIM(A.bulan) = TRIM(D.bulan) AND TRIM(A.kdpemda) = TRIM(D.kdpemda) AND TRIM(A.thang) = TRIM(D.thang)
      LEFT JOIN (
        SELECT TRIM(kdkppn) AS kdkppn, TRIM(bulan) AS bulan, TRIM(kdkabkota) AS kdkabkota, TRIM(thang) AS thang, SUM(nilai) AS total_nilai
        FROM ${tkdTable("detail_kmk_dau", thang)}
        GROUP BY TRIM(kdkppn), TRIM(bulan), TRIM(kdkabkota), TRIM(thang)
      ) SUM_B ON TRIM(A.kdkppn) = SUM_B.kdkppn AND TRIM(A.bulan) = SUM_B.bulan AND TRIM(A.kdpemda) = SUM_B.kdkabkota AND TRIM(A.thang) = SUM_B.thang
      ${whereSql}
      ORDER BY A.bulan DESC, A.kdkppn, A.kdpemda
    `;

    logger.info("Executing DAU Transaksi query", {
      thang: Number.isFinite(thang) ? thang : undefined,
      kppn: kppn || undefined,
      kabkota: kabkota || undefined,
      bulan: Number.isFinite(bulan) ? bulan : undefined
    });

    try {
      const rows = await sequelizeMonev.query(sql, { type: QueryTypes.SELECT, replacements });
      cache.set(cacheKey, rows);
      return res.json({ success: true, data: rows });
    } catch (queryError: any) {
      logger.error(`Error fetching DAU Transaksi: ${queryError.message}`, {
        stack: queryError.stack,
      });
      throw queryError;
    }
  } catch (error: any) {
    logger.error(`Error fetching DAU Transaksi: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Create DAU Detail Transaksi
 */
export const createDauDetailTransaksi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const data = req.body as any; // Cast to any to access all fields from frontend

    if (!data.thang || !data.kdkppn || !data.kdpemda) {
      return res.status(400).json({
        success: false,
        message: "thang, kdkppn, and kdpemda are required",
      });
    }

    // ── JENIS 3: Pencabutan Penundaan ──────────────────────────────────────────
    // Completely different write path: does NOT touch detail_kmk_dau.
    // Exact 10-step port of the old MySQL logic to PostgreSQL.
    if (String(data.jenis || "").trim() === "3") {
      const thang      = String(data.thang    || "");
      const kdkppn     = String(data.kdkppn   || "").trim();
      const kdpemda    = String(data.kdpemda  || "").trim();
      const noKmk      = String(data.no_kmk   || "").trim();   // penundaan KMK (= potong / kmk_tunda)
      const kmkCabut   = String(data.kmk_cabut || "").trim();  // pencabutan KMK number
      const bulanCabut = Number(data.bulancabut || 0);         // 1-12
      const kriteria   = String(data.kriteria || "").trim();
      const jenis      = "3";
      const monthKeys  = ["jan","peb","mar","apr","mei","jun","jul","ags","sep","okt","nov","des"] as const;
      type MonthKey    = typeof monthKeys[number];
      // bulanCabutPadded: "01"-"12" — ALL ref_pencabutan rows use this same bulan value
      const bulanCabutPadded = String(bulanCabut).padStart(2, "0");

      if (!noKmk || !bulanCabut) {
        return res.status(400).json({
          success: false,
          message: "no_kmk (penundaan) dan bulancabut wajib diisi untuk jenis 3",
        });
      }

      // Monthly values from frontend (full rupiah, not millions)
      const monthValues: Record<MonthKey, number> = {} as any;
      for (const m of monthKeys) {
        monthValues[m] = Number((data as any)[m] || 0);
      }

      // ── Step 1: Duplicate check ──────────────────────────────────────────────
      const dupCheck = await sequelizeMonev.query(`
        SELECT id FROM ${tkdTable("ref_kmk_pencabutan", thang)}
        WHERE TRIM(kmk_tunda) = :no_kmk
          AND TRIM(kriteria)  = :kriteria
          AND TRIM(kdkppn)    = :kdkppn
          AND TRIM(kdpemda)   = :kdpemda
        LIMIT 1
      `, { type: QueryTypes.SELECT, replacements: { no_kmk: noKmk, kriteria, kdkppn, kdpemda } }) as any[];

      if (dupCheck.length > 0) {
        return res.status(400).json({
          success: false,
          message: "Data KMK ini sudah pernah dilakukan pencabutan",
        });
      }

      // ── Step 2: Clean old ref_pencabutan for this combination ────────────────
      await sequelizeMonev.query(`
        DELETE FROM ${tkdTable("ref_pencabutan", thang)}
        WHERE TRIM(kdpemda)  = :kdpemda
          AND TRIM(kdkppn)   = :kdkppn
          AND TRIM(jenis)    = :jenis
          AND TRIM(kriteria) = :kriteria
          AND TRIM(no_kmk)   = :no_kmk
      `, { type: QueryTypes.DELETE, replacements: { kdpemda, kdkppn, jenis, kriteria, no_kmk: noKmk } });

      // ── Step 3: Insert per-month rows into ref_pencabutan ────────────────────
      // Key detail from old app: ALL rows use bulan = BULANCABUT (not per-month index).
      for (const m of monthKeys) {
        const val = monthValues[m];
        if (val > 0) {
          await sequelizeMonev.query(`
            INSERT INTO ${tkdTable("ref_pencabutan", thang)}
              (id, thang, jenis, kriteria, no_kmk, kmk_cabut, bulan, uang, kdpemda, kdkppn, "createdAt", "updatedAt")
            VALUES
              ((SELECT COALESCE(MAX(id), 0) + 1 FROM ${tkdTable("ref_pencabutan", thang)}),
               :thang, :jenis, :kriteria, :no_kmk, :kmk_cabut, :bulan, :uang, :kdpemda, :kdkppn,
               DATE_TRUNC('second', NOW()), DATE_TRUNC('second', NOW()))
          `, {
            replacements: {
              thang, jenis, kriteria, no_kmk: noKmk, kmk_cabut: kmkCabut,
              bulan: bulanCabutPadded,  // ALL rows use BULANCABUT, not the month index
              uang: val, kdpemda, kdkppn,
            },
          });
        }
      }

      // ── Step 4: ref_pencabutan cleanup — null fields or bulan="0" ────────────
      await sequelizeMonev.query(`
        DELETE FROM ${tkdTable("ref_pencabutan", thang)}
        WHERE (kdpemda IS NULL OR kdkppn IS NULL OR jenis IS NULL
               OR kriteria IS NULL OR no_kmk IS NULL)
           OR (TRIM(kdpemda) = :kdpemda AND TRIM(kdkppn) = :kdkppn AND TRIM(bulan) = '0')
      `, { type: QueryTypes.DELETE, replacements: { kdpemda, kdkppn } });

      // ── Step 5: Clean old ref_kmk_pencabutan ─────────────────────────────────
      await sequelizeMonev.query(`
        DELETE FROM ${tkdTable("ref_kmk_pencabutan", thang)}
        WHERE TRIM(kdpemda)  = :kdpemda
          AND TRIM(kdkppn)   = :kdkppn
          AND TRIM(jenis)    = :jenis
          AND TRIM(kriteria) = :kriteria
          AND TRIM(kmk_cabut)= :kmk_cabut
          AND TRIM(kmk_tunda)= :no_kmk
      `, { type: QueryTypes.DELETE, replacements: { kdpemda, kdkppn, jenis, kriteria, kmk_cabut: kmkCabut, no_kmk: noKmk } });

      // ── Step 6: Aggregate ref_pencabutan → pivot → bulk INSERT ref_kmk_pencabutan ──
      // The pivot: each grouped row has a `bulan` value; the month column matching that
      // bulan gets `uang`, all others 0. Then SUM aggregates across rows.
      const pencabutanRows = await sequelizeMonev.query(`
        SELECT kdkppn, kdpemda, jenis, kriteria, bulan, SUM(uang) AS uang
        FROM ${tkdTable("ref_pencabutan", thang)}
        WHERE TRIM(kdkppn)   = :kdkppn
          AND TRIM(kdpemda)  = :kdpemda
          AND TRIM(no_kmk)   = :no_kmk
          AND TRIM(kriteria) = :kriteria
        GROUP BY kdkppn, kdpemda, jenis, kriteria, bulan
      `, { type: QueryTypes.SELECT, replacements: { kdkppn, kdpemda, no_kmk: noKmk, kriteria } }) as any[];

      if (pencabutanRows.length > 0) {
        // Build pivot: each row maps its bulan to the correct month column
        const pivot: Record<MonthKey, number> = {
          jan:0, peb:0, mar:0, apr:0, mei:0, jun:0,
          jul:0, ags:0, sep:0, okt:0, nov:0, des:0,
        };
        for (const row of pencabutanRows) {
          const bulanNum = parseInt(String(row.bulan || "0").trim(), 10);
          if (bulanNum >= 1 && bulanNum <= 12) {
            pivot[monthKeys[bulanNum - 1]] = (pivot[monthKeys[bulanNum - 1]] || 0) + Number(row.uang || 0);
          }
        }
        const firstRow = pencabutanRows[0];
        await sequelizeMonev.query(`
          INSERT INTO ${tkdTable("ref_kmk_pencabutan", thang)}
            (id, thang, jenis, kriteria, kmk_tunda, kmk_cabut, kdkppn, kdpemda,
             jan, peb, mar, apr, mei, jun, jul, ags, sep, okt, nov, des,
             "createdAt", "updatedAt")
          VALUES
            ((SELECT COALESCE(MAX(id), 0) + 1 FROM ${tkdTable("ref_kmk_pencabutan", thang)}),
             :thang, :jenis, :kriteria, :no_kmk, :kmk_cabut, :kdkppn, :kdpemda,
             :jan, :peb, :mar, :apr, :mei, :jun, :jul, :ags, :sep, :okt, :nov, :des,
             DATE_TRUNC('second', NOW()), DATE_TRUNC('second', NOW()))
        `, {
          replacements: {
            thang,
            jenis: String(firstRow.jenis || jenis).trim(),
            kriteria: String(firstRow.kriteria || kriteria).trim(),
            no_kmk: noKmk, kmk_cabut: kmkCabut, kdkppn, kdpemda,
            ...pivot,
          },
        });
      }

      // ── Step 7: ref_kmk_pencabutan cleanup — all-zero rows ───────────────────
      await sequelizeMonev.query(`
        DELETE FROM ${tkdTable("ref_kmk_pencabutan", thang)}
        WHERE TRIM(kdpemda)  = :kdpemda AND TRIM(kdkppn) = :kdkppn
          AND TRIM(jenis)    = :jenis   AND TRIM(kriteria) = :kriteria
          AND TRIM(kmk_tunda)= :no_kmk
          AND jan=0 AND peb=0 AND mar=0 AND apr=0 AND mei=0 AND jun=0
          AND jul=0 AND ags=0 AND sep=0 AND okt=0 AND nov=0 AND des=0
      `, { type: QueryTypes.DELETE, replacements: { kdpemda, kdkppn, jenis, kriteria, no_kmk: noKmk } });

      // ── Step 8: ref_penundaan UPDATE — zero months with bulan > BULANCABUT ───
      await sequelizeMonev.query(`
        UPDATE ${tkdTable("ref_penundaan", thang)}
        SET uang = '0', "updatedAt" = DATE_TRUNC('second', NOW())
        WHERE CAST(TRIM(bulan) AS INTEGER) > :bulanCabut
          AND TRIM(kdkppn)   = :kdkppn
          AND TRIM(no_kmk)   = :no_kmk
          AND TRIM(kdpemda)  = :kdpemda
          AND TRIM(kriteria) = :kriteria
      `, { replacements: { bulanCabut, kdkppn, no_kmk: noKmk, kdpemda, kriteria } });

      // ── Step 9: ref_kmk_penundaan UPDATE — fall-through zero + set kmk_cabut ─
      // Zero all months AFTER bulanCabut (cascade, like fall-through switch)
      const zeroSets = monthKeys
        .map((m, i) => (i + 1 > bulanCabut ? `${m} = 0` : null))
        .filter(Boolean);

      const updateSets9 = [
        `kmk_cabut = :kmk_cabut`,
        ...zeroSets,
        `"updatedAt" = DATE_TRUNC('second', NOW())`,
      ].join(", ");

      await sequelizeMonev.query(`
        UPDATE ${tkdTable("ref_kmk_penundaan", thang)}
        SET ${updateSets9}
        WHERE TRIM(no_kmk)   = :no_kmk
          AND TRIM(kdpemda)  = :kdpemda
          AND TRIM(kdkppn)   = :kdkppn
          AND TRIM(jenis)    = :jenis
          AND TRIM(kriteria) = :kriteria
      `, { replacements: { kmk_cabut: kmkCabut, no_kmk: noKmk, kdpemda, kdkppn, jenis, kriteria } });

      // ── Step 10: ref_kmk_penundaan INSERT — "SUDAH DILAKUKAN PENCABUTAN" row ─
      // Re-aggregate from ref_kmk_pencabutan for accurate monthly sums
      const aggRows = await sequelizeMonev.query(`
        SELECT kdkppn, kdpemda, jenis, kriteria,
               SUM(jan) AS jan, SUM(peb) AS peb, SUM(mar) AS mar, SUM(apr) AS apr,
               SUM(mei) AS mei, SUM(jun) AS jun, SUM(jul) AS jul, SUM(ags) AS ags,
               SUM(sep) AS sep, SUM(okt) AS okt, SUM(nov) AS nov, SUM(des) AS des
        FROM ${tkdTable("ref_kmk_pencabutan", thang)}
        WHERE TRIM(kdkppn)   = :kdkppn
          AND TRIM(kdpemda)  = :kdpemda
          AND TRIM(kmk_tunda)= :no_kmk
          AND TRIM(kriteria) = :kriteria
        GROUP BY kdkppn, kdpemda, jenis, kriteria
      `, { type: QueryTypes.SELECT, replacements: { kdkppn, kdpemda, no_kmk: noKmk, kriteria } }) as any[];

      for (const agg of aggRows) {
        const aggMonths: Record<MonthKey, number> = {} as any;
        for (const m of monthKeys) aggMonths[m] = Number(agg[m] || 0);

        await sequelizeMonev.query(`
          INSERT INTO ${tkdTable("ref_kmk_penundaan", thang)}
            (id, thang, jenis, kriteria, no_kmk, uraian, kdkppn, kdpemda,
             jan, peb, mar, apr, mei, jun, jul, ags, sep, okt, nov, des,
             update_data, status_cabut, kmk_cabut, "createdAt", "updatedAt")
          VALUES
            ((SELECT COALESCE(MAX(id), 0) + 1 FROM ${tkdTable("ref_kmk_penundaan", thang)}),
             :thang, :jenis, :kriteria, :no_kmk, 'SUDAH DILAKUKAN PENCABUTAN',
             :kdkppn, :kdpemda,
             :jan, :peb, :mar, :apr, :mei, :jun, :jul, :ags, :sep, :okt, :nov, :des,
             DATE_TRUNC('second', NOW()), '1', :kmk_cabut,
             DATE_TRUNC('second', NOW()), DATE_TRUNC('second', NOW()))
        `, {
          replacements: {
            thang,
            jenis: String(agg.jenis || jenis).trim(),
            kriteria: String(agg.kriteria || kriteria).trim(),
            no_kmk: noKmk, kdkppn, kdpemda, kmk_cabut: kmkCabut,
            ...aggMonths,
          },
        });
      }

      cache.flushAll();
      logger.info("Jenis=3 Pencabutan Penundaan selesai", { thang, kdkppn, kdpemda, noKmk, kmkCabut, bulanCabut });

      return res.status(201).json({
        success: true,
        message: "Data Pencabutan Berhasil Disimpan",
      });
    }
    // ── END JENIS 3 ────────────────────────────────────────────────────────────
    const deleteSql = `
      DELETE FROM ${tkdTable("detail_kmk_dau", data.thang)}
      WHERE kdkppn = :kdkppn AND bulan = :bulan AND kdkabkota = :kdpemda AND thang = :thang 
        AND no_kmk = :no_kmk AND kdakun = :kdakun
    `;
    
    await sequelizeMonev.query(deleteSql, {
      type: QueryTypes.DELETE,
      replacements: {
        kdkppn: String(data.kdkppn || ""),
        bulan: String(data.bulan || ""),
        kdpemda: String(data.kdpemda || ""),
        thang: String(data.thang || ""),
        no_kmk: String(data.no_kmk || ""),
        kdakun: String(data.kdakun || "")
      }
    });

    const sql = `
      INSERT INTO ${tkdTable("detail_kmk_dau", data.thang)} 
      (id, thang, bulan, nmbulan, kdkppn, kdkabkota, jenis_kmk, kriteria, no_kmk, kdakun, nilai, kdsatker, kdlokasi, update_data, "createdAt", "updatedAt")
      VALUES 
      ((SELECT COALESCE(MAX(id), 0) + 1 FROM ${tkdTable("detail_kmk_dau", data.thang)}), :thang, :bulan, :nmbulan, :kdkppn, :kdpemda, :jenis_kmk, :kriteria, :no_kmk, :kdakun, :nilai, :kdsatker, :kdlokasi, DATE_TRUNC('second', NOW()), DATE_TRUNC('second', NOW()), DATE_TRUNC('second', NOW()))
    `;

    const replacements = {
      thang: String(data.thang || ""),
      bulan: String(data.bulan || ""),
      nmbulan: String(data.nmbulan || "").toUpperCase(),
      kdkppn: String(data.kdkppn || ""),
      kdpemda: String(data.kdpemda || ""),
      jenis_kmk: String(data.jenis || ""),
      kriteria: String(data.kriteria || ""),
      no_kmk: String(data.no_kmk || ""),
      kdakun: String(data.kdakun || ""),
      nilai: Number(data.nilai || 0),
      kdsatker: String(data.kdsatker || ""),
      kdlokasi: String(data.kdlokasi || "")
    };

    logger.info("Creating DAU Detail Transaksi", replacements);

    await sequelizeMonev.query(sql, {
      type: QueryTypes.INSERT,
      replacements,
    });

    // --- Sync rekap table: update potongan column (or insert new row if none exists) ---
    try {
      // Re-aggregate total potongan for this (thang, bulan, kdkppn, kdpemda) after the insert
      const totalPotonganRows = await sequelizeMonev.query(`
        SELECT COALESCE(SUM(nilai), 0) AS total_potongan
        FROM ${tkdTable("detail_kmk_dau", data.thang)}
        WHERE TRIM(kdkppn)    = :kdkppn
          AND TRIM(bulan)     = :bulan
          AND TRIM(kdkabkota) = :kdpemda
          AND TRIM(thang)     = :thang
      `, {
        type: QueryTypes.SELECT,
        replacements: {
          kdkppn:  String(data.kdkppn  || ""),
          bulan:   String(data.bulan   || ""),
          kdpemda: String(data.kdpemda || ""),
          thang:   String(data.thang   || ""),
        },
      }) as any[];

      const totalPotongan = Number(totalPotonganRows[0]?.total_potongan || 0);

      // CTE upsert:
      //  1. UPDATE existing rekap row → RETURNING id goes into `updated`
      //  2. INSERT new row only when `updated` is empty (no row was updated)
      //     Reference fields (nmkppn, nmpemda, alokasi_bulan, kdkanwil) are
      //     looked up from existing tables so the new row is complete.
      const upsertRekapSql = `
        WITH updated AS (
          UPDATE ${tkdTable("rekap", data.thang)}
          SET    potongan     = :total_potongan,
                 salur        = GREATEST(alokasi_bulan - :total_potongan, 0),
                 "updatedAt"  = DATE_TRUNC('second', NOW())
          WHERE  TRIM(thang)   = :thang
            AND  TRIM(bulan)   = :bulan
            AND  TRIM(kdkppn)  = :kdkppn
            AND  TRIM(kdpemda) = :kdpemda
          RETURNING id
        )
        INSERT INTO ${tkdTable("rekap", data.thang)}
          (id, thang, bulan, kdkppn, nmkppn, kdpemda, nmpemda, nmbulan,
           pagu, alokasi_bulan, tunda, cabut, potongan, salur, kdkanwil,
           "createdAt", "updatedAt")
        SELECT
          (SELECT COALESCE(MAX(id), 0) + 1 FROM ${tkdTable("rekap", data.thang)}),
          :thang,
          :bulan,
          :kdkppn,
          COALESCE(
            (SELECT TRIM(nmkppn) FROM ${tkdTable("m_transaksi", data.thang)}
             WHERE TRIM(kdkppn) = :kdkppn AND TRIM(kdpemda) = :kdpemda LIMIT 1),
            ''
          ),
          :kdpemda,
          COALESCE(
            (SELECT TRIM(nmpemda) FROM ${tkdTable("m_transaksi", data.thang)}
             WHERE TRIM(kdkppn) = :kdkppn AND TRIM(kdpemda) = :kdpemda LIMIT 1),
            ''
          ),
          :nmbulan,
          0,
          COALESCE(
            (SELECT alokasi FROM ${tkdTable("alokasi_bulanan_list", data.thang)}
             WHERE TRIM(kdkppn) = :kdkppn AND TRIM(kdpemda) = :kdpemda
               AND TRIM(bulan) = :bulan AND TRIM(thang) = :thang LIMIT 1),
            0
          ),
          0,
          0,
          :total_potongan,
          GREATEST(
            COALESCE(
              (SELECT alokasi FROM ${tkdTable("alokasi_bulanan_list", data.thang)}
               WHERE TRIM(kdkppn) = :kdkppn AND TRIM(kdpemda) = :kdpemda
                 AND TRIM(bulan) = :bulan AND TRIM(thang) = :thang LIMIT 1),
              0
            ) - :total_potongan,
            0
          ),
          COALESCE(
            (SELECT TRIM(kdkanwil) FROM ${tkdTable("rekap", data.thang)}
             WHERE TRIM(kdkppn) = :kdkppn LIMIT 1),
            ''
          ),
          DATE_TRUNC('second', NOW()),
          DATE_TRUNC('second', NOW())
        WHERE NOT EXISTS (SELECT 1 FROM updated)
      `;

      await sequelizeMonev.query(upsertRekapSql, {
        replacements: {
          total_potongan: totalPotongan,
          thang:   String(data.thang   || ""),
          bulan:   String(data.bulan   || ""),
          kdkppn:  String(data.kdkppn  || ""),
          kdpemda: String(data.kdpemda || ""),
          nmbulan: String(data.nmbulan || "").toUpperCase(),
        },
      });

      logger.info("Rekap table synced with new potongan", {
        thang: data.thang,
        bulan: data.bulan,
        kdkppn: data.kdkppn,
        kdpemda: data.kdpemda,
        totalPotongan,
      });
    } catch (rekapError: any) {
      // Log but do not abort the response — detail_kmk_dau is already committed
      // and getDauRekapBulanan/getDauRekapByPemda compute live potongan via COALESCE
      logger.error(`Failed to sync rekap table after potongan insert: ${rekapError.message}`, {
        stack: rekapError.stack,
      });
    }

    // Clear related cache
    cache.flushAll();

    return res.status(201).json({
      success: true,
      message: "DAU Detail Transaksi created successfully",
    });
  } catch (error: any) {
    logger.error(`Error creating DAU Detail Transaksi: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get DAU Rekap Bulanan
 */
export const getDauRekapBulanan = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    // Frontend calls with kdpemda and bulan (see hooks), match JS controller behavior
    const { kdpemda, bulan, thang } = req.query as { kdpemda?: string; bulan?: string; thang?: string };

    // Enhanced validation to handle undefined, null, empty, and "undefined" string values
    if (!kdpemda || !bulan || kdpemda === "undefined" || kdpemda === "null" || kdpemda.trim() === "" ||
        bulan === "undefined" || bulan === "null" || bulan.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "kdpemda and bulan are required and must be valid values",
        details: {
          kdpemda: kdpemda,
          bulan: bulan
        }
      });
    }

    // Validate that bulan is a valid number between 1-12
    const bulanNum = parseInt(bulan);
    if (isNaN(bulanNum) || bulanNum < 1 || bulanNum > 12) {
      return res.status(400).json({
        success: false,
        message: "bulan must be a valid number between 1 and 12",
        received: bulan
      });
    }

    const cacheKey = `dau_rekap_bulanan_${kdpemda}_${bulan}_${thang || 'default'}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT r.thang,
             r.kdpemda,
             r.nmpemda,
             r.pagu,
             r.alokasi_bulan,
             UPPER(r.nmbulan) AS nmbulan,
             r.bulan,
             r.tunda,
             r.cabut,
             COALESCE(p.potongan_total, r.potongan) AS potongan,
             r.salur
      FROM ${tkdTable("rekap", thang)} r
      LEFT JOIN (
        SELECT thang, kdkabkota, bulan, SUM(nilai) AS potongan_total
        FROM ${tkdTable("detail_kmk_dau", thang)}
        GROUP BY thang, kdkabkota, bulan
      ) p ON CAST(r.kdpemda AS INTEGER) = CAST(p.kdkabkota AS INTEGER)
         AND CAST(r.bulan AS INTEGER) = CAST(p.bulan AS INTEGER)
         AND CAST(r.thang AS INTEGER) = CAST(p.thang AS INTEGER)
      WHERE CAST(r.kdpemda AS INTEGER) = CAST(:kdpemda AS INTEGER)
        AND CAST(r.bulan AS INTEGER) = CAST(:bulan AS INTEGER)
        ${thang ? 'AND CAST(r.thang AS INTEGER) = CAST(:thang AS INTEGER)' : ''}
    `;

    logger.info("Executing DAU Rekap Bulanan query", { kdpemda, bulan, thang });

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kdpemda, bulan, thang },
    });

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching DAU Rekap Bulanan: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get DAU Rekap Bulanan per Akun (potongan breakdown by kdakun)
 */
export const getDauRekapBulananPerAkun = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { kdpemda, bulan, thang } = req.query as { kdpemda?: string; bulan?: string; thang?: string };

    if (!kdpemda || !bulan || kdpemda === "undefined" || kdpemda === "null" || kdpemda.trim() === "" ||
        bulan === "undefined" || bulan === "null" || bulan.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "kdpemda and bulan are required",
      });
    }

    const bulanNum = parseInt(bulan);
    if (isNaN(bulanNum) || bulanNum < 1 || bulanNum > 12) {
      return res.status(400).json({ success: false, message: "bulan must be between 1 and 12" });
    }

    const sql = `
      SELECT
        TRIM(kdakun)    AS kdakun,
        TRIM(kdkabkota) AS kdpemda,
        TRIM(bulan)     AS bulan,
        TRIM(thang)     AS thang,
        SUM(nilai)      AS nilai
      FROM ${tkdTable("detail_kmk_dau", thang)}
      WHERE CAST(TRIM(kdkabkota) AS INTEGER) = CAST(:kdpemda AS INTEGER)
        AND CAST(TRIM(bulan)     AS INTEGER) = :bulanNum
        ${thang ? 'AND CAST(TRIM(thang) AS INTEGER) = CAST(:thang AS INTEGER)' : ''}
      GROUP BY TRIM(kdakun), TRIM(kdkabkota), TRIM(bulan), TRIM(thang)
      ORDER BY TRIM(kdakun)
    `;

    logger.info("Executing DAU Rekap Bulanan per Akun query", { kdpemda, bulan, thang });

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kdpemda: kdpemda.trim(), bulanNum, thang },
    });

    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching DAU Rekap Bulanan per Akun: ${error.message}`, { stack: error.stack });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get DAU Rekap by Pemda
 */
export const getDauRekapByPemda = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { kdpemda, thang } = req.query as { kdpemda?: string; thang?: string };

    // Enhanced validation to handle undefined, null, empty, and "undefined" string values
    if (!kdpemda || kdpemda === "undefined" || kdpemda === "null" || kdpemda.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "kdpemda is required and must be a valid value",
        received: kdpemda
      });
    }

    const cacheKey = `dau_rekap_${kdpemda}_${thang || 'default'}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT r.thang,
             r.bulan,
             r.kdkppn,
             r.nmkppn,
             r.kdpemda,
             r.nmpemda,
             r.nmbulan,
             r.pagu,
             r.alokasi_bulan,
             r.tunda,
             r.cabut,
             COALESCE(p.potongan_total, r.potongan) AS potongan,
             r.salur,
             r.kdkanwil
      FROM ${tkdTable("rekap", thang)} r
      LEFT JOIN (
        SELECT thang, kdkabkota, bulan, SUM(nilai) AS potongan_total
        FROM ${tkdTable("detail_kmk_dau", thang)}
        GROUP BY thang, kdkabkota, bulan
      ) p ON CAST(r.kdpemda AS INTEGER) = CAST(p.kdkabkota AS INTEGER)
         AND CAST(r.bulan AS INTEGER) = CAST(p.bulan AS INTEGER)
         AND CAST(r.thang AS INTEGER) = CAST(p.thang AS INTEGER)
      WHERE r.kdpemda = :kdpemda
        ${thang ? 'AND CAST(r.thang AS INTEGER) = CAST(:thang AS INTEGER)' : ''}
      ORDER BY r.thang, r.bulan
    `;

    logger.info("Executing DAU Rekap by pemda query", { kdpemda, thang });

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kdpemda, thang },
    });

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching DAU Rekap by Pemda: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get reference jenis options
 */
export const getRefJenisOptions = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { year } = req.query as { year?: string };
    const cacheKey = `ref_jenis_options_${year || 'all'}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT jenis, nmjenis
      FROM ${tkdTable("ref_kmk", year)}
      ORDER BY jenis
    `;

    logger.info(`Executing ref jenis options query (${tkdTable("ref_kmk")})`);

    const rows = await sequelizeMonev.query(sql, { type: QueryTypes.SELECT });
    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching reference jenis options: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get reference kriteria by jenis
 */
export const getRefKriteriaByJenis = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    // Frontend sends ?jenis=... and expects id, id_kriteria, nm_kriteria
    const { jenis, year } = req.query as { jenis?: string; year?: string };

    if (!jenis) {
      return res.status(400).json({
        success: false,
        message: "jenis is required",
      });
    }

    const cacheKey = `ref_kriteria_${jenis}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT id, id_kriteria, nm_kriteria
      FROM ${tkdTable("ref_kmk_dau_kriteria", year)}
      WHERE id = :jenis
      ORDER BY id_kriteria
    `;

    logger.info("Executing reference kriteria by jenis query", { jenis });

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { jenis },
    });

    cache.set(cacheKey, rows, 3600); // Cache for 1 hour
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching reference kriteria by jenis: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get reference dasar pemotongan by kriteria
 */
export const getRefDasarPemotonganByKriteria = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    // Frontend sends ?kriteria=... and expects a list including no_kmk
    const { kriteria, year } = req.query as { kriteria?: string; year?: string };

    if (!kriteria) {
      return res.status(400).json({
        success: false,
        message: "kriteria is required",
      });
    }

    const cacheKey = `ref_dasar_pemotongan_${kriteria}_${year || 'all'}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    // Mirror JS controller: take distinct no_kmk for given kriteria
    const sql = `
      SELECT jenis, kriteria, no_kmk
      FROM ${tkdTable("ref_kmk_dau", year)}
      WHERE kriteria = :kriteria
      GROUP BY jenis, kriteria, no_kmk
      ORDER BY no_kmk DESC
    `;

    logger.info("Executing reference dasar pemotongan by kriteria query", { kriteria });

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kriteria },
    });

    cache.set(cacheKey, rows, 3600); // Cache for 1 hour
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching reference dasar pemotongan by kriteria: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get KMK DAU list
 */
export const getKmkDauList = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { year } = req.query as { year?: string };
    const normalizedYear = year?.toString().trim();
    const user = (req as any).user || {};
    const userRole = String(user.role || "").toLowerCase();
    const isKppnUser = userRole === "kppn" || userRole === "3";
    const isKanwilUser =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");
    const scopedKdkppn = isKppnUser ? String(user.kdkppn || "").trim() : "";
    const scopedKdkanwil = isKanwilUser ? String(user.kdkanwil || "").trim() : "";

    if (isKppnUser && !scopedKdkppn) {
      return res.status(403).json({
        success: false,
        message: "User account configuration error: kdkppn is not set.",
      });
    }

    if (isKanwilUser && !scopedKdkanwil) {
      return res.status(403).json({
        success: false,
        message: "User account configuration error: kdkanwil is not set.",
      });
    }

    const whereParts: string[] = [];
    const replacements: Record<string, any> = {};

    if (normalizedYear) {
      whereParts.push("TRIM(a.thang)::text = :year");
      replacements.year = normalizedYear;
    }

    // KMK rows without unit scope remain visible; scoped rows are restricted by the logged-in unit.
    if (scopedKdkppn) {
      whereParts.push("(COALESCE(TRIM(a.kdkppn), '') = '' OR TRIM(a.kdkppn) = :rbac_kdkppn)");
      replacements.rbac_kdkppn = scopedKdkppn;
    }

    if (scopedKdkanwil) {
      whereParts.push("(COALESCE(TRIM(a.kdkppn), '') = '' OR TRIM(d.kdkanwil) = :rbac_kdkanwil)");
      replacements.rbac_kdkanwil = scopedKdkanwil;
    }

    const cacheKey = `kmk_dau_list_${normalizedYear || "all"}_${scopedKdkanwil || "all"}_${scopedKdkppn || "all"}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    const baseSql = `
      SELECT DISTINCT a.id,
             TRIM(a.thang) AS thang,
             TRIM(a.no_kmk) AS no_kmk,
             a.tgl_kmk,
             EXTRACT(MONTH FROM a.tgl_kmk) AS bulan,
             TRIM(a.uraian) AS uraian,
             TRIM(a.filekmk) AS filekmk,
             TRIM(a.no_kmkcabut) AS no_kmkcabut,
             a.tglcabut,
             TRIM(a.jenis) AS jenis,
             TRIM(nmjenis) AS nmjenis,
             TRIM(a.kriteria) AS kriteria,
             TRIM(nm_kriteria) AS nm_kriteria,
             TRIM(a.status_cabut) AS status_cabut,
             NULLIF(TRIM(a.kdkppn), '') AS kdkppn,
             NULLIF(TRIM(d.kdkanwil), '') AS kdkanwil
      FROM ${tkdTable("ref_kmk_dau", normalizedYear)} a
      LEFT OUTER JOIN (
        SELECT b.jenis, b.nmjenis AS nmjenis FROM ${tkdTable("ref_kmk", normalizedYear)} b
      ) b ON TRIM(a.jenis) = TRIM(b.jenis)
      LEFT OUTER JOIN (
        SELECT 
          TRIM(c.id) AS id, 
          TRIM(c.id_kriteria) AS id_kriteria, 
          TRIM(c.nm_kriteria) AS nm_kriteria 
        FROM ${tkdTable("ref_kmk_dau_kriteria", normalizedYear)} c
      ) c ON TRIM(a.jenis) = TRIM(c.id) AND TRIM(a.kriteria) = TRIM(c.id_kriteria)
      LEFT OUTER JOIN (
        SELECT DISTINCT TRIM(kdkppn) AS kdkppn, TRIM(kdkanwil) AS kdkanwil
        FROM dbref.t_kppn_2024
      ) d ON TRIM(a.kdkppn) = TRIM(d.kdkppn)
      ${whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : ""}
      ORDER BY a.tgl_kmk DESC, a.id DESC
    `;

    logger.info("Executing KMK DAU list query", {
      year: normalizedYear,
      roleScope: userRole || undefined,
      rbac_kdkanwil: scopedKdkanwil || undefined,
      rbac_kdkppn: scopedKdkppn || undefined,
    });

    const rows = await sequelizeMonev.query(baseSql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    cache.set(cacheKey, rows);
    
    // Set cache-control headers to prevent browser caching
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('X-Timestamp', Date.now().toString());
    
    return res.json({ success: true, data: rows, timestamp: Date.now() });
  } catch (error: any) {
    logger.error(`Error fetching KMK DAU list: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Delete KMK DAU
 */
export const deleteKmkDau = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { id } = req.params;
    const { year } = req.query as { year?: string };

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "id is required",
      });
    }

    const sql = `
      DELETE FROM ${tkdTable("ref_kmk_dau", year)} 
      WHERE id = :id
    `;

    logger.info("Executing delete KMK DAU query", { id });

    await sequelizeMonev.query(sql, {
      type: QueryTypes.DELETE,
      replacements: { id },
    });

    // Clear all KMK DAU cache
    cache.flushAll();

    return res.json({
      success: true,
      message: "KMK DAU deleted successfully",
    });
  } catch (error: any) {
    logger.error(`Error deleting KMK DAU: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Create KMK DAU
 */
export const createKmkDau = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    // Handle both JSON and FormData (multipart)
    const data = req.body as KmkBody;

    if (!data || !data.no_kmk || !data.thang) {
      logger.error("Missing required fields", { body: req.body, contentType: req.headers['content-type'] });
      return res.status(400).json({
        success: false,
        message: "no_kmk and thang are required",
      });
    }

    const sql = `
      INSERT INTO ${tkdTable("ref_kmk_dau", data.thang)} 
      (id, no_kmk, thang, tgl_kmk, jenis, kriteria, uraian, kdkppn, kdpemda, filekmk, thangcabut, no_kmkcabut, tglcabut, uraiancabut, status_cabut, "createdAt", "updatedAt")
      VALUES 
      ((SELECT COALESCE(MAX(id), 0) + 1 FROM ${tkdTable("ref_kmk_dau", data.thang)}), :no_kmk, :thang, :tgl_kmk, :jenis, :kriteria, :uraian, :kdkppn, :kdpemda, :filekmk, :thangcabut, :no_kmkcabut, :tglcabut, :uraiancabut, :status_cabut, DATE_TRUNC('second', NOW()), DATE_TRUNC('second', NOW()))
    `;

    const replacements = {
      no_kmk: data.no_kmk,
      thang: data.thang,
      tgl_kmk: data.tgl_kmk || null,
      jenis: data.jenis || null,
      kriteria: data.kriteria || null,
      uraian: data.uraian || null,
      kdkppn: data.kdkppn || null,
      kdpemda: data.kdpemda || null,
      filekmk: (req as any).file?.filename || null,
      thangcabut: data.thangcabut || null,
      no_kmkcabut: data.no_kmkcabut || null,
      tglcabut: data.tglcabut || null,
      uraiancabut: data.uraiancabut || null,
      status_cabut: data.status_cabut || null,
    };

    logger.info("Creating KMK DAU", replacements);

    await sequelizeMonev.query(sql, {
      type: QueryTypes.INSERT,
      replacements,
    });

    // Clear related cache
    cache.flushAll();

    return res.status(201).json({
      success: true,
      message: "KMK DAU created successfully",
    });
  } catch (error: any) {
    logger.error(`Error creating KMK DAU: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get DAU Penundaan Cabut by Pemda
 */
export const getDauPenundaanCabutByPemda = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { kdpemda, thang } = req.query as { kdpemda?: string; thang?: string };
    if (!kdpemda) {
      return res.status(400).json({ success: false, message: "kdpemda is required" });
    }

    const cacheKey = `dau_penundaan_cabut_${kdpemda}_${thang || 'default'}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT a.jenis,
             b.nmjenis,
             a.kriteria,
             c.nm_kriteria,
             a.no_kmk,
             d.kmk_cabut,
             a.kdkppn,
             a.kdpemda,
             a.jan,
             a.peb,
             a.mar,
             a.apr,
             a.mei,
             a.jun,
             a.jul,
             a.ags,
             a.sep,
             a.okt,
             a.nov,
             a.des,
             a.update_data,
             a.status_cabut
      FROM ${tkdTable("ref_kmk_penundaan", thang)} a
      LEFT OUTER JOIN (SELECT b.jenis, b.nmjenis FROM ${tkdTable("ref_kmk", thang)} b) b ON a.jenis = b.jenis
      LEFT OUTER JOIN (SELECT c.id, c.id_kriteria, c.nm_kriteria FROM ${tkdTable("ref_kmk_dau_kriteria", thang)} c) c ON a.jenis = c.id AND a.kriteria = c.id_kriteria
      LEFT OUTER JOIN (
        SELECT d.jenis, d.kriteria, d.kmk_cabut, d.kdkppn, d.kdpemda, d.kmk_tunda
        FROM ${tkdTable("ref_kmk_pencabutan", thang)} d
        GROUP BY d.jenis, d.kriteria, d.kmk_cabut, d.kdkppn, d.kdpemda, d.kmk_tunda
      ) d ON a.jenis = d.jenis AND a.kriteria = d.kriteria AND a.kdkppn = d.kdkppn AND a.kdpemda = d.kdpemda AND a.no_kmk = d.kmk_tunda
      WHERE a.kdpemda = :kdpemda
        ${thang ? 'AND CAST(a.thang AS INTEGER) = CAST(:thang AS INTEGER)' : ''}
      ORDER BY a.no_kmk
    `;

    logger.info("Executing DAU Penundaan Cabut query", { kdpemda, thang });

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kdpemda, thang },
    });

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching DAU Penundaan Cabut by Pemda: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get KMK Penundaan list
 */
export const getKmkPenundaanList = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { no_kmk, thang } = req.query as { no_kmk?: string; thang?: string };
    if (!no_kmk) {
      return res.status(400).json({ success: false, message: "no_kmk is required" });
    }

    const cacheKey = `kmk_penundaan_${no_kmk}_${thang || 'all'}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    const whereParts = ["TRIM(a.no_kmk) = :no_kmk"];
    const replacements: Record<string, any> = { no_kmk };
    if (thang) { whereParts.push("a.thang = :thang"); replacements.thang = thang; }
    const sql = `
      SELECT 
        a.kdkppn,
        a.kdpemda,
        a.no_kmk,
        a.thang,
        (a.jan / 1000000) AS jan,
        (a.peb / 1000000) AS peb,
        (a.mar / 1000000) AS mar,
        (a.apr / 1000000) AS apr,
        (a.mei / 1000000) AS mei,
        (a.jun / 1000000) AS jun,
        (a.jul / 1000000) AS jul,
        (a.ags / 1000000) AS ags,
        (a.sep / 1000000) AS sep,
        (a.okt / 1000000) AS okt,
        (a.nov / 1000000) AS nov,
        (a.des / 1000000) AS des,
        b.nmkppn,
        c.nmpemda
      FROM ${tkdTable("ref_kmk_penundaan", thang)} a
      LEFT JOIN ${tkdTable("alokasi_bulanan", thang)} b ON a.kdkppn = b.kdkppn
      LEFT JOIN ${tkdTable("m_dau_24", thang)} c ON a.kdkppn = c.kdkppn AND a.kdpemda = c.kdpemda
      WHERE ${whereParts.join(" AND ")}
      ORDER BY a.kdkppn, a.kdpemda
    `;

    logger.info("Executing KMK Penundaan list query", { no_kmk, thang: thang || undefined });

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching KMK Penundaan list: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Create KMK Cabut
 */
export const createKmkCabut = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const data = req.body as any;

    if (!data.no_kmk || !data.thangcabut) {
      return res.status(400).json({
        success: false,
        message: "no_kmk (kmktunda) and thangcabut are required",
      });
    }

    const sql = `
      INSERT INTO ${tkdTable("ref_kmk_cabut", data.thangcabut)} 
      (id, kmktunda, thangcabut, no_kmkcabut, tglcabut, uraiancabut, "createdAt", "updatedAt")
      VALUES 
      ((SELECT COALESCE(MAX(id), 0) + 1 FROM ${tkdTable("ref_kmk_cabut", data.thangcabut)}), :kmktunda, :thangcabut, :no_kmkcabut, :tglcabut, :uraiancabut, DATE_TRUNC('second', NOW()), DATE_TRUNC('second', NOW()))
    `;

    const replacements = {
      kmktunda: data.no_kmk,
      thangcabut: data.thangcabut,
      no_kmkcabut: data.no_kmkcabut || null,
      tglcabut: data.tglcabut || null,
      uraiancabut: data.uraiancabut || null,
    };

    logger.info("Creating KMK Cabut", replacements);

    await sequelizeMonev.query(sql, {
      type: QueryTypes.INSERT,
      replacements,
    });

    // Clear related cache
    cache.flushAll();

    return res.status(201).json({
      success: true,
      message: "KMK Cabut created successfully",
    });
  } catch (error: any) {
    logger.error(`Error creating KMK Cabut: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get dasar penundaan options
 */
export const getDasarPenundaanOptions = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { year } = req.query as { year?: string };
    const cacheKey = "dasar_penundaan_options";
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    // Return list of penundaan KMK from ref_kmk_dau (jenis='2') with details for cancellation
    const sql = `
      SELECT DISTINCT ON (TRIM(no_kmk))
        TRIM(no_kmk) AS no_kmk,
        tgl_kmk,
        jenis,
        kriteria,
        uraian
      FROM ${tkdTable("ref_kmk_dau", year)}
      WHERE jenis = '2'
      ORDER BY TRIM(no_kmk), tgl_kmk DESC
    `;

    logger.info("Executing dasar penundaan options query");

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
    });

    logger.info(`Dasar penundaan options returned ${rows.length} rows`, { 
      sample: rows.length > 0 ? rows[0] : null 
    });

    cache.set(cacheKey, rows, 3600); // Cache for 1 hour
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching dasar penundaan options: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get dasar pencabutan options
 */
export const getDasarPencabutanOptions = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { year } = req.query as { year?: string };
    const cacheKey = "kmk_dasar_pencabutan_options";
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    logger.info("Executing Dasar Pencabutan options query");
    
    const sql = `
      SELECT
        a.kmktunda,
        a.no_kmkcabut,
        a.tglcabut,
        a.uraiancabut,
        a.thangcabut
      FROM ${tkdTable("ref_kmk_cabut", year)} a
      WHERE a.no_kmkcabut IS NOT NULL AND TRIM(a.no_kmkcabut) <> ''
      ORDER BY a.id DESC
    `;
    
    const rows = await sequelizeMonev.query(sql, { type: QueryTypes.SELECT });

    cache.set(cacheKey, rows, 3600);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching dasar pencabutan options: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get KPPN by No KMK
 */
export const getKppnByNoKmk = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    interface Params { no_kmk?: string }
    interface Row { kdkppn: string; nmkppn: string; no_kmk: string }

    const { no_kmk, year } = req.query as { no_kmk?: string; year?: string };
    const kmk = (no_kmk || "").toString().trim();

    if (!kmk) {
      return res.status(400).json({
        success: false,
        message: "no_kmk is required",
      });
    }

    const cacheKey = `kmk_kppn_by_${kmk}`;
    const cached = cache.get(cacheKey) as Row[] | undefined;
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT DISTINCT a.kdkppn AS kdkppn, c.nmkppn AS nmkppn, TRIM(a.no_kmk) AS no_kmk
      FROM ${tkdTable("ref_kmk_penundaan", year)} a
      INNER JOIN ${tkdTable("alokasi_bulanan", year)} c ON a.kdkppn = c.kdkppn
      WHERE TRIM(a.no_kmk) = :no_kmk
      ORDER BY a.kdkppn
    `;

    logger.info("Executing KPPN by no_kmk query", { no_kmk: kmk });

    const rows = (await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { no_kmk: kmk },
    })) as Row[];

    cache.set(cacheKey, rows, 1800); // Cache for 30 minutes
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching KPPN by no_kmk: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get Kab/Kota by No KMK
 */
export const getKabKotaByNoKmk = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    interface Params { kppn?: string }
    interface Row { kdkabkota: string; nmkabkota: string }

    const { kppn, year } = req.query as { kppn?: string; year?: string };
    const kppnCode = (kppn || "").toString().trim();

    const cacheKey = `kmk_kabkota_by_${kppnCode || 'all'}`;
    const cached = cache.get(cacheKey) as Row[] | undefined;
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT DISTINCT a.kdpemda AS kdkabkota, b.nmpemda AS nmkabkota
      FROM ${tkdTable("ref_kmk_penundaan", year)} a
      LEFT JOIN ${tkdTable("m_dau_24", year)} b ON a.kdkppn = b.kdkppn AND a.kdpemda = b.kdpemda
      ${kppnCode ? "WHERE a.kdkppn = :kppn" : ""}
      ORDER BY a.kdpemda
    `;

    logger.info("Executing Kab/Kota by KPPN query", { kppn: kppnCode || undefined });

    const rows = (await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: kppnCode ? { kppn: kppnCode } : {},
    })) as Row[];

    cache.set(cacheKey, rows, 1800); // Cache for 30 minutes
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching Kab/Kota by KPPN: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get KMK Potongan list
 */
export const getKmkPotonganList = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { no_kmk, thang } = req.query as {
      no_kmk?: string;
      thang?: string;
    };

    if (!no_kmk || !thang) {
      return res.status(400).json({
        success: false,
        message: "no_kmk and thang are required",
      });
    }

    const cacheKey = `kmk_potongan_${no_kmk}_${thang}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT 
        a.kdkppn,
        a.kdpemda,
        a.no_kmk,
        a.thang,
        (a.jan / 1000000) AS jan,
        (a.peb / 1000000) AS peb,
        (a.mar / 1000000) AS mar,
        (a.apr / 1000000) AS apr,
        (a.mei / 1000000) AS mei,
        (a.jun / 1000000) AS jun,
        (a.jul / 1000000) AS jul,
        (a.ags / 1000000) AS ags,
        (a.sep / 1000000) AS sep,
        (a.okt / 1000000) AS okt,
        (a.nov / 1000000) AS nov,
        (a.des / 1000000) AS des,
        b.nmkppn,
        c.nmpemda
      FROM ${tkdTable("ref_kmk_penundaan", thang)} a
      LEFT JOIN ${tkdTable("alokasi_bulanan", thang)} b ON a.kdkppn = b.kdkppn
      LEFT JOIN ${tkdTable("m_dau_24", thang)} c ON a.kdkppn = c.kdkppn AND a.kdpemda = c.kdpemda
      WHERE TRIM(a.no_kmk) = :no_kmk AND a.thang = :thang
      ORDER BY a.kdkppn, a.kdpemda
    `;

    logger.info("Executing KMK Potongan list query", { no_kmk, thang });

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { no_kmk, thang },
    });

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching KMK Potongan list: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get KMK Pemotongan list
 */
export const getKmkPemotonganList = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    // Normalize and validate query params (support multiple aliases for robustness)
    const { no_kmk: qNoKmk, thang } = req.query as { no_kmk?: string; thang?: string };
    const rawNoKmk = (
      (qNoKmk as any) ??
      (req.query as any)?.nokmk ??
      (req.query as any)?.noKmk ??
      (req.query as any)?.nomorKmk ??
      ""
    ).toString();
    const no_kmk = rawNoKmk.trim();

    if (!no_kmk) {
      return res.status(400).json({ success: false, message: "no_kmk is required" });
    }

    const cacheKey = `kmk_pemotongan_${no_kmk}_${thang || 'all'}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    const whereParts: string[] = ["TRIM(a.no_kmk) = :no_kmk"];
    const replacements: Record<string, any> = { no_kmk };
    if (thang) { whereParts.push("a.thang = :thang"); replacements.thang = thang; }

    // Detail-level pemotongan data comes from tkd.detail_kmk_dau
    const sql = `
      SELECT 
        a.id,
        a.thang,
        a.nmbulan,
        a.no_kmk,
        a.kdkppn,
        a.bulan,
        a.kdakun,
        a.kdsatker,
        a.kdlokasi,
        a.kriteria,
        a.kdkabkota,
        a.nilai AS nilai,
        b.nmpemda,
        b.nmkppn
      FROM ${tkdTable("detail_kmk_dau", thang)} a
      LEFT JOIN ${tkdTable("m_dau_24", thang)} b ON a.kdkppn = b.kdkppn AND a.kdkabkota = b.kdpemda
      WHERE ${whereParts.join(" AND ")}
      ORDER BY a.kdkppn, a.kdkabkota, a.bulan
    `;

    logger.info("Executing KMK Pemotongan query", { no_kmk, thang: thang || undefined });

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching KMK Pemotongan list: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Delete KMK Penundaan
 */
export const deleteKmkPenundaan = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { no_kmk, thang } = req.body as {
      no_kmk?: string;
      thang?: string;
    };

    if (!no_kmk || !thang) {
      return res.status(400).json({
        success: false,
        message: "no_kmk and thang are required",
      });
    }

    const sql = `
      DELETE FROM ${tkdTable("ref_kmk_penundaan", thang)} 
      WHERE TRIM(no_kmk) = :no_kmk AND thang = :thang
    `;

    logger.info("Executing delete KMK Penundaan query", { no_kmk, thang });

    await sequelizeMonev.query(sql, {
      type: QueryTypes.DELETE,
      replacements: { no_kmk, thang },
    });

    // Clear related cache
    const cachePattern = `kmk_penundaan_${no_kmk}_${thang}`;
    cache.del(cachePattern);

    return res.json({
      success: true,
      message: "KMK Penundaan deleted successfully",
    });
  } catch (error: any) {
    logger.error(`Error deleting KMK Penundaan: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get alokasi bulanan per daerah dari tabel alokasi_bulanan_list
 * GET /transfer-daerah/dau/alokasi-bulanan?kdpemda=&bulan=&thang=
 * Digunakan untuk kalkulasi otomatis 25% × alokasi pada form rekam penundaan
 */
export const getAlokasiBuilananPerDaerah = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { kdpemda, bulan, thang } = req.query as {
      kdpemda?: string;
      bulan?: string;
      thang?: string;
    };

    if (!kdpemda || !bulan) {
      return res.status(400).json({
        success: false,
        message: "kdpemda dan bulan wajib diisi",
      });
    }

    const year = thang || String(new Date().getFullYear());
    const cacheKey = `alokasi_bulanan_${kdpemda}_${bulan}_${year}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT kdkppn, nmkppn, kdpemda, nmpemda, alokasi
      FROM ${tkdTable("alokasi_bulanan_list", year)}
      WHERE kdpemda = :kdpemda AND bulan = :bulan AND thang = :thang
      LIMIT 1
    `;

    logger.info("Executing alokasi bulanan per daerah query", { kdpemda, bulan, thang: year });

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kdpemda, bulan, thang: year },
    });

    cache.set(cacheKey, rows, 1800); // Cache 30 menit
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching alokasi bulanan per daerah: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Create / rekam data penundaan baru ke ref_kmk_penundaan
 * POST /transfer-daerah/dau/kmk/rekam-penundaan
 * Body: { thang, no_kmk, jenis, kriteria, uraian, kdkppn, kdpemda, jan, peb, mar, apr, mei, jun, jul, ags, sep, okt, nov, des }
 */
export const createRekamPenundaan = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const data = req.body as {
      thang: string | number;
      no_kmk: string;
      jenis?: string;
      kriteria?: string;
      uraian?: string;
      kdkppn: string;
      kdpemda: string;
      jan?: number; peb?: number; mar?: number; apr?: number;
      mei?: number; jun?: number; jul?: number; ags?: number;
      sep?: number; okt?: number; nov?: number; des?: number;
    };

    if (!data.thang || !data.no_kmk || !data.kdkppn || !data.kdpemda) {
      return res.status(400).json({
        success: false,
        message: "thang, no_kmk, kdkppn, dan kdpemda wajib diisi",
      });
    }

    const thang = String(data.thang);

    // Check if record already exists for this combination
    const existCheck = await sequelizeMonev.query(
      `SELECT id FROM ${tkdTable("ref_kmk_penundaan", thang)}
       WHERE TRIM(no_kmk) = :no_kmk AND TRIM(kdkppn) = :kdkppn AND TRIM(kdpemda) = :kdpemda AND thang = :thang
       LIMIT 1`,
      {
        type: QueryTypes.SELECT,
        replacements: {
          no_kmk: data.no_kmk.trim(),
          kdkppn: data.kdkppn.trim(),
          kdpemda: data.kdpemda.trim(),
          thang,
        },
      }
    ) as any[];

    if (existCheck.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Data penundaan untuk KMK, KPPN, dan Pemda ini sudah ada",
      });
    }

    const sql = `
      INSERT INTO ${tkdTable("ref_kmk_penundaan", thang)}
        (id, thang, jenis, kriteria, no_kmk, uraian, kdkppn, kdpemda,
         jan, peb, mar, apr, mei, jun, jul, ags, sep, okt, nov, des,
         update_data, status_cabut, "createdAt", "updatedAt")
      VALUES
        ((SELECT COALESCE(MAX(id), 0) + 1 FROM ${tkdTable("ref_kmk_penundaan", thang)}),
         :thang, :jenis, :kriteria, :no_kmk, :uraian, :kdkppn, :kdpemda,
         :jan, :peb, :mar, :apr, :mei, :jun, :jul, :ags, :sep, :okt, :nov, :des,
         DATE_TRUNC('second', NOW()), '0',
         DATE_TRUNC('second', NOW()), DATE_TRUNC('second', NOW()))
    `;

    const replacements = {
      thang,
      jenis: data.jenis || "2",
      kriteria: data.kriteria || null,
      no_kmk: data.no_kmk.trim(),
      uraian: data.uraian || null,
      kdkppn: data.kdkppn.trim(),
      kdpemda: data.kdpemda.trim(),
      jan: Number(data.jan || 0),
      peb: Number(data.peb || 0),
      mar: Number(data.mar || 0),
      apr: Number(data.apr || 0),
      mei: Number(data.mei || 0),
      jun: Number(data.jun || 0),
      jul: Number(data.jul || 0),
      ags: Number(data.ags || 0),
      sep: Number(data.sep || 0),
      okt: Number(data.okt || 0),
      nov: Number(data.nov || 0),
      des: Number(data.des || 0),
    };

    logger.info("Creating Rekam Penundaan", {
      thang, no_kmk: data.no_kmk, kdkppn: data.kdkppn, kdpemda: data.kdpemda,
    });

    await sequelizeMonev.query(sql, {
      type: QueryTypes.INSERT,
      replacements,
    });

    cache.flushAll();

    return res.status(201).json({
      success: true,
      message: "Data Penundaan Berhasil Disimpan",
    });
  } catch (error: any) {
    logger.error(`Error creating rekam penundaan: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get KMK Pencabutan by No KMK
 */
export const getKmkPencabutanByNoKmk = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { no_kmk, year } = req.query as { no_kmk?: string; year?: string };
    if (!no_kmk) {
      return res.status(400).json({ success: false, message: "no_kmk is required" });
    }

    const cacheKey = `kmk_pencabutan_data_${no_kmk}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT 
        a.no_kmk,
        a.tgl_kmk,
        a.no_kmkcabut,
        a.tglcabut,
        c.nm_kriteria AS nm_kriteria,
        b.nmjenis AS nmjenis,
        a.kdkppn,
        a.kdpemda,
        d.nmkppn,
        d.nmpemda
      FROM ${tkdTable("ref_kmk_dau", year)} a
      LEFT OUTER JOIN (SELECT b.jenis, b.nmjenis FROM ${tkdTable("ref_kmk", year)} b) b ON a.jenis = b.jenis
      LEFT OUTER JOIN (SELECT c.id_kriteria, c.nm_kriteria FROM ${tkdTable("ref_kmk_dau_kriteria", year)} c) c ON a.kriteria = c.id_kriteria
      LEFT OUTER JOIN (SELECT d.kdkppn, d.kdpemda, d.nmkppn, d.nmpemda FROM ${tkdTable("alokasi_bulanan", year)} d) d ON a.kdkppn = d.kdkppn AND a.kdpemda = d.kdpemda
      WHERE a.kdkppn IS NOT NULL AND TRIM(a.no_kmk) = :no_kmk
      GROUP BY a.id, a.no_kmk, a.kdkppn, a.kdpemda, a.thang, a.tgl_kmk, a.uraian, a.filekmk, a.jenis, a.kriteria, a.no_kmkcabut, a.tglcabut, c.nm_kriteria, b.nmjenis, d.nmkppn, d.nmpemda
      ORDER BY a.id DESC
    `;

    logger.info("Executing KMK Pencabutan data query", { no_kmk });

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { no_kmk },
    });

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching KMK Pencabutan by No KMK: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get reference kode akun options
 */
export const getRefKodeAkunOptions = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { kriteria, year } = req.query as { kriteria?: string; year?: string };
    if (!kriteria) {
      return res.status(400).json({ success: false, message: "kriteria is required" });
    }

    const cacheKey = `ref_kode_akun_${kriteria}`;
    const cached = cache.get(cacheKey);
    if (false && cached) { // Caching disabled for realtime data
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT jenis_pmk, kriteria, kdakun AS akun, kdsatker, nmakun
      FROM ${tkdTable("ref_detail_potongan", year)}
      WHERE kriteria = :kriteria
      ORDER BY kdakun
    `;

    logger.info("Executing reference kode akun options query", { kriteria });

    const rows = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kriteria },
    });

    cache.set(cacheKey, rows, 3600); // Cache for 1 hour
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching reference kode akun options: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get upload laporan KPPN (Laporan Keuangan only, jenis = '01')
 */
export const getUploadLaporanKeuanganKppn = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const user = (req as any).user || {};
    const userRole = String(user.role || "").toLowerCase();
    const isKppnUser = userRole === "kppn" || userRole === "3";
    const isKanwilUser =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");

    const tahun = ((req.query as any)?.tahun || "").toString().trim();
    const kdkppn = ((req.query as any)?.kdkppn || "").toString().trim();
    const periode = ((req.query as any)?.periode || "").toString().trim();

    // Pagination params
    const parsedPage = Number.parseInt(((req.query as any)?.page || "").toString(), 10);
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const parsedLimit = Number.parseInt(((req.query as any)?.limit || "").toString(), 10);
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 100) : 10;
    const offset = (page - 1) * limit;

    const effectiveKdkppn = isKppnUser
      ? String(user.kdkppn || "").trim()
      : kdkppn;
    const effectiveKdkanwil = isKanwilUser
      ? String(user.kdkanwil || "").trim()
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

    const whereParts: string[] = [`TRIM(a.jenis) = '01'`];
    const replacements: Record<string, any> = {};

    if (tahun) {
      whereParts.push("TRIM(a.tahun) = :tahun");
      replacements.tahun = tahun;
    }

    if (effectiveKdkppn) {
      whereParts.push("TRIM(a.kdkppn) = :kdkppn");
      replacements.kdkppn = effectiveKdkppn;
    }

    if (effectiveKdkanwil) {
      whereParts.push("TRIM(b.kdkanwil) = :rbac_kdkanwil");
      replacements.rbac_kdkanwil = effectiveKdkanwil;
    }

    if (periode) {
      whereParts.push("TRIM(a.periode) = :periode");
      replacements.periode = periode;
    }

    const whereClause = whereParts.join(" AND ");

    // Count query
    const countSql = `
      SELECT COUNT(*) AS total
      FROM ${tkdTable("upload_data_kppn", tahun)} a
      LEFT JOIN dbref.t_kppn_2026 b
        ON TRIM(a.kdkppn) = TRIM(b.kdkppn)
      WHERE ${whereClause}
    `;

    const sql = `
      SELECT
        a.id,
        TRIM(a.tahun) AS tahun,
        TRIM(a.kdkppn) AS kdkppn,
        TRIM(b.nmkppn) AS nmkppn,
        TRIM(a.jenis) AS jenis,
        TRIM(c.nmjenis) AS nmjenis,
        TRIM(a.periode) AS periode,
        COALESCE(NULLIF(TRIM(d.nmperiode), ''), TRIM(a.periode)) AS nmperiode,
        TRIM(a.subperiode) AS subperiode,
        COALESCE(NULLIF(TRIM(e.nmsubperiode), ''), TRIM(a.subperiode)) AS nmsubperiode,
        CASE
          WHEN COALESCE(NULLIF(TRIM(e.nmsubperiode), ''), '') <> ''
            THEN CONCAT(COALESCE(NULLIF(TRIM(d.nmperiode), ''), TRIM(a.periode)), ' - ', TRIM(e.nmsubperiode))
          ELSE COALESCE(NULLIF(TRIM(d.nmperiode), ''), TRIM(a.periode))
        END AS periode_label,
        COALESCE(NULLIF(a.catatan, ''), '') AS uraian,
        a.file,
        a.fileasli,
        a.filename,
        a.tipe,
        a.ukuran,
        COALESCE(a.waktu, a.created_at) AS waktu_upload
      FROM ${tkdTable("upload_data_kppn", tahun)} a
      LEFT JOIN dbref.t_kppn_2026 b
        ON TRIM(a.kdkppn) = TRIM(b.kdkppn)
      LEFT JOIN ${tkdTable("ref_jenis_laporan", tahun)} c
        ON TRIM(a.jenis) = TRIM(c.kdjenis)
      LEFT JOIN ${tkdTable("ref_periode_kppn", tahun)} d
        ON TRIM(a.periode) = TRIM(d.kdperiode)
      LEFT JOIN ${tkdTable("ref_subperiode_kppn", tahun)} e
        ON TRIM(a.periode) = TRIM(e.kdperiode)
       AND TRIM(a.subperiode) = TRIM(e.subkdperiode)
      WHERE ${whereClause}
      ORDER BY COALESCE(a.waktu, a.created_at) DESC, a.id DESC
      LIMIT :limit OFFSET :offset
    `;

    logger.info("Executing upload laporan keuangan KPPN query", {
      tahun: tahun || undefined,
      kdkppn: effectiveKdkppn || undefined,
      kdkanwil: effectiveKdkanwil || undefined,
      periode: periode || undefined,
      page,
      limit,
    });

    const [countResult, rows] = await Promise.all([
      sequelizeMonev.query<{ total: string }>(countSql, {
        type: QueryTypes.SELECT,
        replacements,
      }),
      sequelizeMonev.query<UploadLaporanKppnRow>(sql, {
        type: QueryTypes.SELECT,
        replacements: { ...replacements, limit, offset },
      }),
    ]);

    const total = Number.parseInt(countResult?.[0]?.total || "0", 10);

    return res.json({ success: true, data: rows, total });
  } catch (error: any) {
    logger.error(`Error fetching upload laporan keuangan KPPN: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Download uploaded laporan file by upload_data_kppn.id
 */
export const getUploadLaporanKeuanganKppnFile = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, message: "Invalid id" });
    }

    const sql = `
      SELECT
        a.id,
        a.file,
        a.fileasli,
        a.filename
      FROM ${tkdTable("upload_data_kppn")} a
      WHERE a.id = :id
        AND TRIM(a.jenis) = '01'
      LIMIT 1
    `;

    const rows = await sequelizeMonev.query<UploadLaporanKppnRow>(sql, {
      type: QueryTypes.SELECT,
      replacements: { id },
    });

    const row = rows?.[0];
    if (!row) {
      return res.status(404).json({ success: false, message: "Data tidak ditemukan" });
    }

    const resolvedPath = resolveUploadKppnFilePath(row);
    if (!resolvedPath) {
      logger.warn("File upload laporan KPPN tidak ditemukan di disk", {
        id,
        file: row.file,
        filename: row.filename,
        uploadDir,
      });
      return res.status(404).json({ success: false, message: "File tidak ditemukan" });
    }

    const downloadName =
      (row.fileasli || "").toString().trim() ||
      (row.filename || "").toString().trim() ||
      path.basename(resolvedPath);

    res.download(resolvedPath, downloadName);
    return res;
  } catch (error: any) {
    logger.error(`Error downloading upload laporan keuangan KPPN file: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Delete upload laporan KPPN (Laporan Keuangan tab)
 */
export const deleteUploadLaporanKeuanganKppn = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, message: "Invalid id" });
    }

    const sql = `
      DELETE FROM ${tkdTable("upload_data_kppn")}
      WHERE id = :id
        AND TRIM(jenis) = '01'
    `;

    await sequelizeMonev.query(sql, {
      type: QueryTypes.DELETE,
      replacements: { id },
    });

    cache.flushAll();

    return res.json({
      success: true,
      message: "Laporan berhasil dihapus",
      data: { id },
    });
  } catch (error: any) {
    logger.error(`Error deleting upload laporan keuangan KPPN: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get upload laporan Monev KPPN (jenis = '02')
 */
export const getUploadLaporanMonevKppn = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const user = (req as any).user || {};
    const userRole = String(user.role || "").toLowerCase();
    const isKppnUser = userRole === "kppn" || userRole === "3";
    const isKanwilUser =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");

    const tahun = ((req.query as any)?.tahun || "").toString().trim();
    const kdkppn = ((req.query as any)?.kdkppn || "").toString().trim();
    const periode = ((req.query as any)?.periode || "").toString().trim();

    // Pagination params
    const parsedPage = Number.parseInt(((req.query as any)?.page || "").toString(), 10);
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const parsedLimit = Number.parseInt(((req.query as any)?.limit || "").toString(), 10);
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 100) : 10;
    const offset = (page - 1) * limit;

    const effectiveKdkppn = isKppnUser
      ? String(user.kdkppn || "").trim()
      : kdkppn;
    const effectiveKdkanwil = isKanwilUser
      ? String(user.kdkanwil || "").trim()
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

    const whereParts: string[] = [`TRIM(a.jenis) = '02'`];
    const replacements: Record<string, any> = {};

    if (tahun) {
      whereParts.push("TRIM(a.tahun) = :tahun");
      replacements.tahun = tahun;
    }

    if (effectiveKdkppn) {
      whereParts.push("TRIM(a.kdkppn) = :kdkppn");
      replacements.kdkppn = effectiveKdkppn;
    }

    if (effectiveKdkanwil) {
      whereParts.push("TRIM(b.kdkanwil) = :rbac_kdkanwil");
      replacements.rbac_kdkanwil = effectiveKdkanwil;
    }

    if (periode) {
      whereParts.push("TRIM(a.periode) = :periode");
      replacements.periode = periode;
    }

    const whereClause = whereParts.join(" AND ");

    // Count query
    const countSql = `
      SELECT COUNT(*) AS total
      FROM ${tkdTable("upload_data_kppn", tahun)} a
      LEFT JOIN dbref.t_kppn_2026 b
        ON TRIM(a.kdkppn) = TRIM(b.kdkppn)
      WHERE ${whereClause}
    `;

    const sql = `
      SELECT
        a.id,
        TRIM(a.tahun) AS tahun,
        TRIM(a.kdkppn) AS kdkppn,
        TRIM(b.nmkppn) AS nmkppn,
        TRIM(a.jenis) AS jenis,
        TRIM(c.nmjenis) AS nmjenis,
        TRIM(a.periode) AS periode,
        COALESCE(NULLIF(TRIM(e.nmsubperiode), ''), TRIM(a.periode)) AS nmsubperiode,
        COALESCE(NULLIF(a.catatan, ''), '') AS uraian,
        a.file,
        a.fileasli,
        a.filename,
        a.tipe,
        a.ukuran,
        COALESCE(a.waktu, a.created_at) AS waktu_upload
      FROM ${tkdTable("upload_data_kppn", tahun)} a
      LEFT JOIN dbref.t_kppn_2026 b
        ON TRIM(a.kdkppn) = TRIM(b.kdkppn)
      LEFT JOIN ${tkdTable("ref_jenis_laporan")} c
        ON TRIM(a.jenis) = TRIM(c.kdjenis)
      LEFT JOIN (
        SELECT
          TRIM(jenis) AS jenis,
          TRIM(subkdperiode) AS subkdperiode,
          MAX(TRIM(nmsubperiode)) AS nmsubperiode
        FROM ${tkdTable("ref_subperiode_kppn", tahun)}
        GROUP BY TRIM(jenis), TRIM(subkdperiode)
      ) e
        ON TRIM(a.jenis) = e.jenis
       AND TRIM(a.periode) = e.subkdperiode
      WHERE ${whereClause}
      ORDER BY COALESCE(a.waktu, a.created_at) DESC, a.id DESC
      LIMIT :limit OFFSET :offset
    `;

    logger.info("Executing upload laporan monev KPPN query", {
      tahun: tahun || undefined,
      kdkppn: effectiveKdkppn || undefined,
      kdkanwil: effectiveKdkanwil || undefined,
      periode: periode || undefined,
      page,
      limit,
    });

    const [countResult, rows] = await Promise.all([
      sequelizeMonev.query<{ total: string }>(countSql, {
        type: QueryTypes.SELECT,
        replacements,
      }),
      sequelizeMonev.query<UploadLaporanKppnRow>(sql, {
        type: QueryTypes.SELECT,
        replacements: { ...replacements, limit, offset },
      }),
    ]);

    const total = Number.parseInt(countResult?.[0]?.total || "0", 10);

    return res.json({ success: true, data: rows, total });
  } catch (error: any) {
    logger.error(`Error fetching upload laporan monev KPPN: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Download uploaded monev file by upload_data_kppn.id
 */
export const getUploadLaporanMonevKppnFile = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, message: "Invalid id" });
    }

    const sql = `
      SELECT
        a.id,
        a.file,
        a.fileasli,
        a.filename
      FROM ${tkdTable("upload_data_kppn")} a
      WHERE a.id = :id
        AND TRIM(a.jenis) = '02'
      LIMIT 1
    `;

    const rows = await sequelizeMonev.query<UploadLaporanKppnRow>(sql, {
      type: QueryTypes.SELECT,
      replacements: { id },
    });

    const row = rows?.[0];
    if (!row) {
      return res.status(404).json({ success: false, message: "Data tidak ditemukan" });
    }

    const resolvedPath = resolveUploadKppnFilePath(row);
    if (!resolvedPath) {
      logger.warn("File upload laporan monev KPPN tidak ditemukan di disk", {
        id,
        file: row.file,
        filename: row.filename,
        uploadDir,
      });
      return res.status(404).json({ success: false, message: "File tidak ditemukan" });
    }

    const downloadName =
      (row.fileasli || "").toString().trim() ||
      (row.filename || "").toString().trim() ||
      path.basename(resolvedPath);

    res.download(resolvedPath, downloadName);
    return res;
  } catch (error: any) {
    logger.error(`Error downloading upload laporan monev KPPN file: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Delete upload laporan monev KPPN
 */
export const deleteUploadLaporanMonevKppn = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, message: "Invalid id" });
    }

    const sql = `
      DELETE FROM ${tkdTable("upload_data_kppn")}
      WHERE id = :id
        AND TRIM(jenis) = '02'
    `;

    await sequelizeMonev.query(sql, {
      type: QueryTypes.DELETE,
      replacements: { id },
    });

    cache.flushAll();

    return res.json({
      success: true,
      message: "Laporan berhasil dihapus",
      data: { id },
    });
  } catch (error: any) {
    logger.error(`Error deleting upload laporan monev KPPN: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get upload laporan Monev Kanwil (jenis = '02')
 */
export const getUploadLaporanMonevKanwil = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const user = (req as any).user || {};
    const userRole = String(user.role || "").toLowerCase();
    const isKppnUser = userRole === "kppn" || userRole === "3";
    const isKanwilUser =
      userRole === "kanwil_djpb" ||
      userRole === "kanwil" ||
      userRole === "2" ||
      userRole.includes("kanwil");

    const tahun = ((req.query as any)?.tahun || "").toString().trim();
    const kdkanwil = ((req.query as any)?.kdkanwil || "").toString().trim();
    const periode = ((req.query as any)?.periode || "").toString().trim();

    // Pagination params
    const parsedPage = Number.parseInt(((req.query as any)?.page || "").toString(), 10);
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const parsedLimit = Number.parseInt(((req.query as any)?.limit || "").toString(), 10);
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 100) : 10;
    const offset = (page - 1) * limit;

    let effectiveKdkanwil = kdkanwil;

    if (isKanwilUser || isKppnUser) {
      effectiveKdkanwil = String(user.kdkanwil || "").trim();

      if (isKppnUser && !effectiveKdkanwil && user.kdkppn) {
        // Query to find kdkanwil for this kppn
        const kppnInfo = await sequelizeMonev.query<{ kdkanwil: string }>(
          `SELECT TRIM(kdkanwil) as kdkanwil FROM dbref.t_kppn_2026 WHERE TRIM(kdkppn) = :kdkppn LIMIT 1`,
          {
            type: QueryTypes.SELECT,
            replacements: { kdkppn: String(user.kdkppn).trim() },
          }
        );
        if (kppnInfo?.[0]?.kdkanwil) {
          effectiveKdkanwil = kppnInfo[0].kdkanwil.trim();
        }
      }

      if (!effectiveKdkanwil) {
        return res.status(403).json({
          success: false,
          message: "User account configuration error: kdkanwil is not set.",
        });
      }
    }

    const whereParts: string[] = [`TRIM(a.jenis) = '02'`];
    const replacements: Record<string, any> = {};

    if (tahun) {
      whereParts.push("TRIM(a.tahun) = :tahun");
      replacements.tahun = tahun;
    }

    if (effectiveKdkanwil) {
      whereParts.push("TRIM(a.kdkanwil) = :kdkanwil");
      replacements.kdkanwil = effectiveKdkanwil;
    }

    if (periode) {
      whereParts.push("TRIM(a.periode) = :periode");
      replacements.periode = periode;
    }

    const whereClause = whereParts.join(" AND ");

    // Count query
    const countSql = `
      SELECT COUNT(*) AS total
      FROM ${tkdTable("upload_data_kanwil")} a
      WHERE ${whereClause}
    `;

    const sql = `
      SELECT
        a.id,
        TRIM(a.tahun) AS tahun,
        TRIM(a.kdkanwil) AS kdkanwil,
        TRIM(b.nmkanwil) AS nmkanwil,
        TRIM(a.jenis) AS jenis,
        TRIM(c.nmjenis) AS nmjenis,
        TRIM(a.periode) AS periode,
        COALESCE(NULLIF(TRIM(d.nmperiode), ''), TRIM(a.periode)) AS nmperiode,
        COALESCE(NULLIF(a.catatan, ''), '') AS uraian,
        a.file,
        a.fileasli,
        a.filename,
        a.tipe,
        a.ukuran,
        COALESCE(a.waktu, a.created_at) AS waktu_upload
      FROM ${tkdTable("upload_data_kanwil")} a
      LEFT JOIN dbref.t_kanwil_2024 b
        ON TRIM(a.kdkanwil) = TRIM(b.kdkanwil)
      LEFT JOIN ${tkdTable("ref_jenis_laporan")} c
        ON TRIM(a.jenis) = TRIM(c.kdjenis)
      LEFT JOIN ${tkdTable("ref_periode_kanwil")} d
        ON TRIM(a.periode) = TRIM(d.kdperiode)
      WHERE ${whereClause}
      ORDER BY COALESCE(a.waktu, a.created_at) DESC, a.id DESC
      LIMIT :limit OFFSET :offset
    `;

    logger.info("Executing upload laporan monev Kanwil query", {
      tahun: tahun || undefined,
      kdkanwil: effectiveKdkanwil || undefined,
      periode: periode || undefined,
      page,
      limit,
    });

    const [countResult, rows] = await Promise.all([
      sequelizeMonev.query<{ total: string }>(countSql, {
        type: QueryTypes.SELECT,
        replacements,
      }),
      sequelizeMonev.query<UploadLaporanKanwilRow>(sql, {
        type: QueryTypes.SELECT,
        replacements: { ...replacements, limit, offset },
      }),
    ]);

    const total = Number.parseInt(countResult?.[0]?.total || "0", 10);

    return res.json({ success: true, data: rows, total });
  } catch (error: any) {
    logger.error(`Error fetching upload laporan monev Kanwil: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Download uploaded monev Kanwil file by upload_data_kanwil.id
 */
export const getUploadLaporanMonevKanwilFile = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, message: "Invalid id" });
    }

    const sql = `
      SELECT
        a.id,
        a.file,
        a.fileasli,
        a.filename
      FROM ${tkdTable("upload_data_kanwil")} a
      WHERE a.id = :id
        AND TRIM(a.jenis) = '02'
      LIMIT 1
    `;

    const rows = await sequelizeMonev.query<UploadLaporanKanwilRow>(sql, {
      type: QueryTypes.SELECT,
      replacements: { id },
    });

    const row = rows?.[0];
    if (!row) {
      return res.status(404).json({ success: false, message: "Data tidak ditemukan" });
    }

    const fileValue = (row.file || "").toString().trim();
    if (/^https?:\/\//i.test(fileValue)) {
      res.redirect(fileValue);
      return res;
    }

    const resolvedPath = resolveUploadKanwilFilePath(row);
    if (!resolvedPath) {
      logger.warn("File upload laporan monev Kanwil tidak ditemukan di disk", {
        id,
        file: row.file,
        filename: row.filename,
        uploadKanwilDir,
      });
      return res.status(404).json({ success: false, message: "File tidak ditemukan" });
    }

    const downloadName =
      (row.fileasli || "").toString().trim() ||
      (row.filename || "").toString().trim() ||
      path.basename(resolvedPath);

    res.download(resolvedPath, downloadName);
    return res;
  } catch (error: any) {
    logger.error(`Error downloading upload laporan monev Kanwil file: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Delete upload laporan monev Kanwil
 */
export const deleteUploadLaporanMonevKanwil = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, message: "Invalid id" });
    }

    const sql = `
      DELETE FROM ${tkdTable("upload_data_kanwil")}
      WHERE id = :id
        AND TRIM(jenis) = '02'
    `;

    await sequelizeMonev.query(sql, {
      type: QueryTypes.DELETE,
      replacements: { id },
    });

    cache.flushAll();

    return res.json({
      success: true,
      message: "Laporan berhasil dihapus",
      data: { id },
    });
  } catch (error: any) {
    logger.error(`Error deleting upload laporan monev Kanwil: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};
