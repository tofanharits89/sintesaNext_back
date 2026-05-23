import { Request, Response } from "express";
import { Op, QueryTypes } from "sequelize";
import fs from "fs/promises";
import path from "path";
import Carisatker from "../../../models/Carisatker.js";
import logger from "../../../config/logger.js";
import sequelize from "../../../config/sequelize.js";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import { RbacQueryService } from "../../inquiry-data/services/rbac-query.service.js";
import {
  fetchDipaRevisionsHtml,
  parseDipaRevisionsHtml,
  proxySatudjaUrl,
} from "../services/satudja.service.js";

// Dynamically detect available columns to maximize returned fields
let CACHED_ATTRIBUTES: string[] | null = null;
async function getAvailableAttributes(): Promise<string[]> {
  if (CACHED_ATTRIBUTES) return CACHED_ATTRIBUTES;
  try {
    // PostgreSQL compatible: use information_schema instead of describeTable
    const [results] = await sequelize.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'carisatker'
      ORDER BY ordinal_position
    `);
    const dbCols = (results as any[]).map((r) => r.column_name);
    const modelCols = Object.keys((Carisatker as any).rawAttributes || {});
    const attrs = modelCols.filter((c) => dbCols.includes(c));
    CACHED_ATTRIBUTES = attrs.length ? attrs : modelCols;
    (logger as any).info("[carisatker] Attributes resolved", {
      count: CACHED_ATTRIBUTES.length,
      sample: CACHED_ATTRIBUTES.slice(0, 10),
    });
    return CACHED_ATTRIBUTES;
  } catch (e: any) {
    const fallback = Object.keys((Carisatker as any).rawAttributes || {});
    (logger as any).warn("[carisatker] Column detection failed, using model attributes", {
      error: e?.message,
      count: fallback.length,
    });
    CACHED_ATTRIBUTES = fallback;
    return CACHED_ATTRIBUTES;
  }
}

interface DipaDocumentRow {
  kddept: string | null;
  kdunit: string | null;
  kdsatker: string | null;
  kddekon: string | null;
  norev: string | number | null;
  tg: string | Date | null;
  jam: string | null;
  size: string | number | null;
  nmfile: string | null;
  folder: string | null;
  fileorpdf: string | null;
}

interface DipaTableRow {
  table_schema: string;
  table_name: string;
}

const DIPA_MIN_YEAR = 2013;
const DIPA_MAX_YEAR = 2100;
const DIPA_SMB_ROOT = path.win32.normalize(
  process.env.DIPA_SMB_ROOT || "\\\\10.216.208.137\\kumpulan_adk",
);

function normalizeYear(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const year = Number.parseInt(String(value), 10);
  if (!Number.isFinite(year)) return null;
  if (year < DIPA_MIN_YEAR || year > DIPA_MAX_YEAR) return null;
  return year;
}

function isSafeFileName(fileName: string): boolean {
  if (!fileName) return false;
  if (fileName.includes("..")) return false;
  if (fileName.includes("/") || fileName.includes("\\")) return false;
  if (/[<>:"|?*]/.test(fileName)) return false;
  return true;
}

function isSafeFolderPath(folder: string): boolean {
  if (!folder) return true;
  if (folder.includes("..")) return false;
  if (/^[\\/]/.test(folder)) return false;
  if (/[<>:"|?*]/.test(folder)) return false;

  const parts = folder.split(/[\\/]+/).filter(Boolean);
  return parts.every((segment) => segment !== "." && segment !== "..");
}

function normalizeFolderPath(folder: string): string {
  return folder.replace(/[\\/]+/g, "\\").replace(/^\\+|\\+$/g, "").trim();
}

function formatFileSize(sizeValue: unknown): string {
  const sizeNum = Number(sizeValue);
  if (!Number.isFinite(sizeNum) || sizeNum < 0) {
    const fallback = String(sizeValue ?? "").trim();
    return fallback || "-";
  }

  if (sizeNum < 1024) return `${sizeNum} B`;
  const kb = sizeNum / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

function getYearRootFolder(year: number): string {
  if (year >= 2013 && year <= 2018) {
    return `ADK ${year} DIPA`;
  }
  return `ADK_${year}_DIPA`;
}

function normalizeCode(value: unknown, width: number): string | null {
  const code = String(value ?? "").trim();
  if (!code) return null;
  const digitsOnly = code.replace(/\D/g, "");
  if (!digitsOnly) return null;
  return digitsOnly.padStart(width, "0").slice(-width);
}

function buildPatternSubfolder(row: DipaDocumentRow, year: number): string | null {
  const threeDigitCode = normalizeCode(row.kddept, 3);
  const twoDigitCode = normalizeCode(row.kdunit, 2);
  if (!threeDigitCode || !twoDigitCode) return null;

  if (year === 2023) {
    return `${threeDigitCode}\\${twoDigitCode}`;
  }

  return `${twoDigitCode}\\${threeDigitCode}`;
}

function uniqueNonEmpty(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function buildDipaFileCandidates(row: DipaDocumentRow, year: number): string[] {
  const fileName = String(row.nmfile ?? "").trim();
  const rawFolder = String(row.folder ?? "").trim();
  const normalizedFolder = rawFolder ? normalizeFolderPath(rawFolder) : "";
  const rootFolder = getYearRootFolder(year);
  const generatedSubfolder = buildPatternSubfolder(row, year);

  const candidates = [
    normalizedFolder ? path.win32.join(DIPA_SMB_ROOT, normalizedFolder, fileName) : "",
    normalizedFolder ? path.win32.join(DIPA_SMB_ROOT, rootFolder, normalizedFolder, fileName) : "",
    generatedSubfolder ? path.win32.join(DIPA_SMB_ROOT, rootFolder, generatedSubfolder, fileName) : "",
    generatedSubfolder ? path.win32.join(DIPA_SMB_ROOT, generatedSubfolder, fileName) : "",
    path.win32.join(DIPA_SMB_ROOT, rootFolder, fileName),
  ];

  return uniqueNonEmpty(candidates.map((item) => path.win32.normalize(item)));
}

async function getAvailableDipaYears(): Promise<number[]> {
  const tableRows = await sequelizeMonev.query<DipaTableRow>(
    `
      SELECT table_schema, table_name
      FROM information_schema.tables
      WHERE table_type = 'BASE TABLE'
        AND table_schema ~ '^monev[0-9]{4}$'
        AND table_name ~ '^ftp_dipa_list_[0-9]{4}$'
    `,
    { type: QueryTypes.SELECT },
  );

  const years = new Set<number>();

  for (const row of tableRows) {
    const schemaYear = Number.parseInt(row.table_schema.replace("monev", ""), 10);
    const tableYear = Number.parseInt(row.table_name.replace("ftp_dipa_list_", ""), 10);

    if (!Number.isFinite(schemaYear) || !Number.isFinite(tableYear)) continue;
    if (schemaYear !== tableYear) continue;
    if (schemaYear < DIPA_MIN_YEAR || schemaYear > DIPA_MAX_YEAR) continue;

    years.add(schemaYear);
  }

  return Array.from(years).sort((a, b) => b - a);
}

async function queryDipaDocumentsByYear(kdsatker: string, year: number): Promise<DipaDocumentRow[]> {
  const sql = `
    SELECT kddept, kdunit, kdsatker, kddekon, norev, tg, jam, size, nmfile, folder, fileorpdf
    FROM monev${year}.ftp_dipa_list_${year}
    WHERE TRIM(kdsatker) = :kdsatker
    ORDER BY tg, nmfile ASC
  `;

  return sequelizeMonev.query<DipaDocumentRow>(sql, {
    type: QueryTypes.SELECT,
    replacements: { kdsatker },
  });
}

function mapDipaDocument(row: DipaDocumentRow, year: number) {
  const rawFolder = String(row.folder ?? "").trim();
  return {
    year,
    kddept: String(row.kddept ?? "").trim(),
    kdunit: String(row.kdunit ?? "").trim(),
    kdsatker: String(row.kdsatker ?? "").trim(),
    kddekon: String(row.kddekon ?? "").trim(),
    norev: String(row.norev ?? "").trim(),
    tg: row.tg,
    jam: String(row.jam ?? "").trim(),
    size: row.size,
    sizeLabel: formatFileSize(row.size),
    nmfile: String(row.nmfile ?? "").trim(),
    folder: rawFolder,
    fileorpdf: String(row.fileorpdf ?? "").trim(),
    status: "available" as const,
    download: {
      year,
      nmfile: String(row.nmfile ?? "").trim(),
      folder: rawFolder,
      norev: String(row.norev ?? "").trim(),
    },
  };
}

async function ensureSatkerAccess(
  req: Request | any,
  res: Response | any,
  kdsatker: string,
): Promise<boolean> {
  const satkerRow = await (Carisatker as any).findOne({
    attributes: ["kdsatker", "kdkanwil", "kdkppn"],
    where: { kdsatker },
  });

  if (!satkerRow) {
    res.status(404).json({
      success: false,
      message: "Carisatker not found",
    });
    return false;
  }

  const rbacService = new RbacQueryService();
  const rbacCondition = rbacService.getRbacCondition((req as any).user);

  if (rbacCondition) {
    if ((rbacCondition as any).error) {
      res.status(403).json({
        success: false,
        message: (rbacCondition as any).error,
      });
      return false;
    }

    const clause = (rbacCondition as any).clause;
    if (clause) {
      const match = clause.match(/main\.(\w+)\s*=\s*'(.+)'/);
      if (match) {
        const field = match[1];
        const expectedValue = match[2];
        const actualValue = String((satkerRow as any)[field] ?? "");

        if (actualValue !== expectedValue) {
          res.status(403).json({
            success: false,
            message: "Anda tidak memiliki akses untuk melihat data satker ini",
          });
          return false;
        }
      }
    }
  }

  return true;
}

/**
 * Get all Carisatker with optional search functionality
 * GET /api/v1/carisatker
 * Behavior preserved from src/controllers/carisatkerController.js
 */
export const getAllCarisatker = async (req: Request | any, res: Response | any) => {
  try {
    // Debug logging for test environment
    if (process.env.NODE_ENV === "test") {
      console.log(`[CONTROLLER DEBUG] getAllCarisatker called`);
      console.log(`[CONTROLLER DEBUG] req.user:`, (req as any).user ? "exists" : "undefined");
      console.log(`[CONTROLLER DEBUG] Headers:`, Object.keys(req.headers));
    }

    const { search } = req.query || {};

    // Build where clause for search
    const whereClause: any = {};

    // Apply RBAC filtering based on user role first
    const rbacService = new RbacQueryService();
    const rbacCondition = rbacService.getRbacCondition((req as any).user);

    // Debug logging to check user object and RBAC condition
    (logger as any).debug(`[carisatker] User context:`, {
      userId: (req as any).user?.id,
      userRole: (req as any).user?.role,
      kdkanwil: (req as any).user?.kdkanwil,
      kdkppn: (req as any).user?.kdkppn,
      rbacCondition,
    });

    if (rbacCondition) {
      if ((rbacCondition as any).error) {
        // RBAC error - return 403 Forbidden
        (logger as any).warn(`[carisatker] RBAC Error for user ${(req as any).user?.id}:`, {
          error: (rbacCondition as any).error,
          userRole: (req as any).user?.role,
          kdkanwil: (req as any).user?.kdkanwil,
        });
        return res.status(403).json({
          success: false,
          message: (rbacCondition as any).error,
        });
      }

      // Parse RBAC clause to extract field and value
      // Expected format: "main.kdkanwil = '123'" or "main.kdkppn = '456'"
      const clause = (rbacCondition as any).clause;
      (logger as any).debug(`[carisatker] RBAC clause:`, { clause });

      if (clause) {
        const match = clause.match(/main\.(\w+)\s*=\s*'(.+)'/);
        if (match) {
          const field = match[1]; // e.g., 'kdkanwil' or 'kdkppn'
          const value = match[2]; // e.g., '123'

          // Store RBAC filter separately
          (whereClause as any)[field] = value;

          (logger as any).info(`[carisatker] Will apply RBAC filter:`, {
            userId: (req as any).user?.id,
            userRole: (req as any).user?.role,
            field,
            value,
            search,
          });
        }
      }
    }

    if (search) {
      // PostgreSQL-compatible case-insensitive search using ILIKE
      const searchCondition: any = {
        [Op.or]: [
          { kdsatker: { [Op.iLike]: `%${search}%` } }, // PostgreSQL ILIKE for case-insensitive search
          { nmsatker: { [Op.iLike]: `%${search}%` } }, // PostgreSQL ILIKE for case-insensitive search
        ],
      };

      // If we have both RBAC filter and search, use Op.and
      if (Object.keys(whereClause).length > 0) {
        (whereClause as any)[Op.and] = [searchCondition];
      } else {
        Object.assign(whereClause, searchCondition);
      }

      // Debug logging for search
      (logger as any).debug(`[carisatker] Search query for "${search}":`, {
        searchTerm: search,
        whereClause: JSON.stringify(whereClause, null, 2),
      });
    }

    const attributes = await getAvailableAttributes();

    // Log the final whereClause before executing query
    (logger as any).debug(`[carisatker] Final whereClause:`, {
      whereClause: JSON.stringify(whereClause, null, 2),
      hasRbacFilter: Object.keys(whereClause).some(key => key !== 'Op'),
    });

    const carisatkerData = await (Carisatker as any).findAll({
      attributes,
      where: whereClause,
      order: [["kdsatker", "ASC"]],
    });

    // Enhanced logging for debugging search issues
    (logger as any).info(`[carisatker] Retrieved ${carisatkerData.length} carisatker records`, {
      search,
      resultCount: carisatkerData.length,
      userRole: (req as any).user?.role,
      userId: (req as any).user?.id,
      kdkanwil: (req as any).user?.kdkanwil,
      rbacApplied: !!rbacCondition && !(rbacCondition as any).error,
    });

    // Log sample of first few results to verify filtering
    if (carisatkerData.length > 0) {
      (logger as any).debug(`[carisatker] First 3 results:`, carisatkerData.slice(0, 3).map((item: any) => ({
        kdsatker: item.kdsatker,
        nmsatker: item.nmsatker,
        kdkanwil: item.kdkanwil,
      })));
    }

    // Log first few results for debugging
    if (search && carisatkerData.length > 0) {
      (logger as any).debug(
        `[carisatker] First 3 results for search "${search}":`,
        carisatkerData.slice(0, 3).map((item: any) => ({
          kdsatker: item.kdsatker,
          nmsatker: item.nmsatker,
        })),
      );
    } else if (search && carisatkerData.length === 0) {
      (logger as any).warn(`[carisatker] No results found for search "${search}"`);
    }

    return res.json({
      success: true,
      data: carisatkerData,
    });
  } catch (error: any) {
    (logger as any).error("Error retrieving carisatker data:", {
      error: error?.message,
      stack: error?.stack,
      userId: (req as any).user?.id,
    });

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve carisatker data",
      error: process.env.NODE_ENV === "development" ? error?.message : "Internal server error",
    });
  }
};

/**
 * Get ADK/DIPA document list for a satker.
 * GET /api/v1/carisatker/:kdsatker/dipa-documents
 */
export const getSatkerDipaDocuments = async (req: Request | any, res: Response | any) => {
  try {
    const kdsatker = String((req as any).params?.kdsatker ?? "").trim();
    const requestedYear = normalizeYear((req as any).query?.year);

    if ((req as any).query?.year !== undefined && requestedYear === null) {
      return res.status(400).json({
        success: false,
        message: `Year must be between ${DIPA_MIN_YEAR} and ${DIPA_MAX_YEAR}`,
      });
    }

    const hasAccess = await ensureSatkerAccess(req, res, kdsatker);
    if (!hasAccess) return;

    const availableYears = await getAvailableDipaYears();
    const yearsToQuery = requestedYear
      ? availableYears.includes(requestedYear)
        ? [requestedYear]
        : []
      : availableYears;

    if (requestedYear && yearsToQuery.length === 0) {
      return res.json({
        success: true,
        data: [],
        meta: {
          availableYears,
          yearsQueried: [requestedYear],
          total: 0,
        },
      });
    }

    const perYearRows = await Promise.all(
      yearsToQuery.map((year) => queryDipaDocumentsByYear(kdsatker, year)),
    );

    const documents = yearsToQuery.flatMap((year, index) =>
      perYearRows[index].map((row) => mapDipaDocument(row, year)),
    );

    return res.json({
      success: true,
      data: documents,
      meta: {
        availableYears,
        yearsQueried: yearsToQuery,
        total: documents.length,
      },
    });
  } catch (error: any) {
    (logger as any).error("[carisatker] Failed to fetch DIPA documents", {
      error: error?.message,
      stack: error?.stack,
      kdsatker: (req as any)?.params?.kdsatker,
      year: (req as any)?.query?.year,
      userId: (req as any)?.user?.id,
    });

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve satker ADK/DIPA documents",
      error: process.env.NODE_ENV === "development" ? error?.message : "Internal server error",
    });
  }
};

/**
 * Download ADK/DIPA document file for a satker.
 * GET /api/v1/carisatker/:kdsatker/dipa-documents/download
 */
export const downloadSatkerDipaDocument = async (req: Request | any, res: Response | any) => {
  try {
    const kdsatker = String((req as any).params?.kdsatker ?? "").trim();
    const year = normalizeYear((req as any).query?.year);
    const nmfile = String((req as any).query?.nmfile ?? "").trim();
    const folder = String((req as any).query?.folder ?? "").trim();
    const norev = String((req as any).query?.norev ?? "").trim();

    if (year === null) {
      return res.status(400).json({
        success: false,
        message: `Year must be between ${DIPA_MIN_YEAR} and ${DIPA_MAX_YEAR}`,
      });
    }

    if (!isSafeFileName(nmfile)) {
      return res.status(400).json({
        success: false,
        message: "Invalid nmfile parameter",
      });
    }

    if (!isSafeFolderPath(folder)) {
      return res.status(400).json({
        success: false,
        message: "Invalid folder parameter",
      });
    }

    const hasAccess = await ensureSatkerAccess(req, res, kdsatker);
    if (!hasAccess) return;

    const availableYears = await getAvailableDipaYears();
    if (!availableYears.includes(year)) {
      return res.status(404).json({
        success: false,
        message: `No ftp_dipa_list table found for year ${year}`,
      });
    }

    const rows = await queryDipaDocumentsByYear(kdsatker, year);
    const normalizedFolder = normalizeFolderPath(folder);

    const matchedRows = rows.filter((row) => {
      const sameName = String(row.nmfile ?? "").trim() === nmfile;
      if (!sameName) return false;

      if (normalizedFolder) {
        const rowFolder = normalizeFolderPath(String(row.folder ?? "").trim());
        if (rowFolder !== normalizedFolder) return false;
      }

      if (norev) {
        const rowNoRev = String(row.norev ?? "").trim();
        if (rowNoRev !== norev) return false;
      }

      return true;
    });

    const selectedRow = matchedRows[0];
    if (!selectedRow) {
      return res.status(404).json({
        success: false,
        message: "Document metadata not found",
      });
    }

    const selectedFileName = String(selectedRow.nmfile ?? "").trim();
    const candidates = buildDipaFileCandidates(selectedRow, year);

    let resolvedPath: string | null = null;
    for (const candidate of candidates) {
      try {
        const stat = await fs.stat(candidate);
        if (stat.isFile()) {
          resolvedPath = candidate;
          break;
        }
      } catch {
        // Try next candidate.
      }
    }

    if (!resolvedPath) {
      (logger as any).warn("[carisatker] DIPA file not found in storage", {
        kdsatker,
        year,
        nmfile: selectedFileName,
        folder: selectedRow.folder,
        norev: selectedRow.norev,
        candidates,
      });
      return res.status(404).json({
        success: false,
        message: "File tidak ditemukan pada storage ADK/DIPA",
      });
    }

    (logger as any).info("[carisatker] DIPA file download", {
      userId: (req as any)?.user?.id,
      kdsatker,
      year,
      nmfile: selectedFileName,
      path: resolvedPath,
    });

    res.download(resolvedPath, selectedFileName);
    return;
  } catch (error: any) {
    (logger as any).error("[carisatker] Failed to download DIPA document", {
      error: error?.message,
      stack: error?.stack,
      kdsatker: (req as any)?.params?.kdsatker,
      year: (req as any)?.query?.year,
      nmfile: (req as any)?.query?.nmfile,
      userId: (req as any)?.user?.id,
    });

    return res.status(500).json({
      success: false,
      message: "Failed to download satker ADK/DIPA document",
      error: process.env.NODE_ENV === "development" ? error?.message : "Internal server error",
    });
  }
};

/**
 * Get Carisatker by specific code
 * GET /api/v1/carisatker/:kdsatker
 * Behavior preserved from src/controllers/carisatkerController.js
 */
export const getCarisatkerByCode = async (req: Request | any, res: Response | any) => {
  try {
    const { kdsatker } = req.params || {};

    if (!kdsatker) {
      return res.status(400).json({
        success: false,
        message: "Kdsatker parameter is required",
      });
    }

    const attributes = await getAvailableAttributes();
    const carisatkerData = await (Carisatker as any).findOne({
      attributes,
      where: { kdsatker },
    });

    if (!carisatkerData) {
      return res.status(404).json({
        success: false,
        message: "Carisatker not found",
      });
    }

    // Apply RBAC check - ensure user has permission to view this satker
    const rbacService = new RbacQueryService();
    const rbacCondition = rbacService.getRbacCondition((req as any).user);

    if (rbacCondition) {
      if ((rbacCondition as any).error) {
        (logger as any).warn(`[carisatker] RBAC Error for user ${(req as any).user?.id}:`, {
          error: (rbacCondition as any).error,
          userRole: (req as any).user?.role,
          kdsatker,
        });
        return res.status(403).json({
          success: false,
          message: (rbacCondition as any).error,
        });
      }

      // Check if the retrieved satker matches the user's jurisdiction
      const clause = (rbacCondition as any).clause;
      if (clause) {
        const match = clause.match(/main\.(\w+)\s*=\s*'(.+)'/);
        if (match) {
          const field = match[1]; // e.g., 'kdkanwil' or 'kdkppn'
          const expectedValue = match[2]; // e.g., '123'
          const actualValue = carisatkerData[field];

          if (actualValue !== expectedValue) {
            (logger as any).warn(`[carisatker] Access denied - user attempted to access unauthorized satker:`, {
              userId: (req as any).user?.id,
              userRole: (req as any).user?.role,
              kdsatker,
              requestedField: field,
              expectedValue,
              actualValue,
            });
            return res.status(403).json({
              success: false,
              message: "Anda tidak memiliki akses untuk melihat data satker ini",
            });
          }

          (logger as any).info(`[carisatker] RBAC check passed:`, {
            userId: (req as any).user?.id,
            userRole: (req as any).user?.role,
            kdsatker,
            field,
            value: actualValue,
          });
        }
      }
    }

    (logger as any).info(`Retrieved carisatker by code: ${kdsatker}`, {
      userId: (req as any).user?.id,
      userRole: (req as any).user?.role,
      rbacApplied: !!rbacCondition && !(rbacCondition as any).error,
    });

    return res.json({
      success: true,
      data: carisatkerData,
    });
  } catch (error: any) {
    (logger as any).error("Error retrieving carisatker by code:", {
      error: error?.message,
      stack: error?.stack,
      kdsatker: (req as any).params?.kdsatker,
      userId: (req as any).user?.id,
    });

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve carisatker data",
      error: process.env.NODE_ENV === "development" ? error?.message : "Internal server error",
    });
  }
};

// ─── SatuDJA Integration ──────────────────────────────────────────────────────

interface SatkerRefRow {
  kddept: string;
  kdunit: string;
}

/**
 * Get DIPA revision list for a satker from SatuDJA.
 * GET /api/v1/satker/:kdsatker/dipa-revisions
 *
 * Steps:
 *  1. Lookup kddept + kdunit from dbref.t_satker_2026
 *  2. Login to SatuDJA (cached session)
 *  3. POST to SatuDJA download_adk endpoint
 *  4. Parse HTML response → return structured JSON
 */
export const getSatkerDipaRevisions = async (req: Request | any, res: Response | any) => {
  try {
    const kdsatker = String((req as any).params?.kdsatker ?? "").trim();
    if (!kdsatker) {
      return res.status(400).json({ success: false, message: "kdsatker is required" });
    }

    const tahun = String((req as any).query?.tahun || "2026").trim();

    // 1. Verify satker access (RBAC)
    const hasAccess = await ensureSatkerAccess(req, res, kdsatker);
    if (!hasAccess) return;

    // 2. Lookup kddept and kdunit from reference table
    let refRows: SatkerRefRow[] = [];
    try {
      refRows = await sequelizeMonev.query<SatkerRefRow>(
        `SELECT TRIM(kddept) AS kddept, TRIM(kdunit) AS kdunit
         FROM dbref.t_satker_${tahun}
         WHERE TRIM(kdsatker) = :kdsatker
         LIMIT 1`,
        { type: QueryTypes.SELECT, replacements: { kdsatker } },
      );
    } catch (err) {
      (logger as any).warn(`[satker] Table t_satker_${tahun} query failed, falling back to t_satker_2026`, err);
      refRows = await sequelizeMonev.query<SatkerRefRow>(
        `SELECT TRIM(kddept) AS kddept, TRIM(kdunit) AS kdunit
         FROM dbref.t_satker_2026
         WHERE TRIM(kdsatker) = :kdsatker
         LIMIT 1`,
        { type: QueryTypes.SELECT, replacements: { kdsatker } },
      );
    }

    if (!refRows.length) {
      return res.status(404).json({
        success: false,
        message: `Satker ${kdsatker} tidak ditemukan dalam tabel referensi t_satker_${tahun} maupun t_satker_2026`,
      });
    }

    const { kddept, kdunit } = refRows[0]!;

    // 3. Fetch HTML from SatuDJA
    const html = await fetchDipaRevisionsHtml(kddept, kdunit, kdsatker, tahun);

    // 4. Parse HTML → structured revisions (filtered by kdsatker)
    const revisions = parseDipaRevisionsHtml(html, kdsatker);

    (logger as any).info("[satker] SatuDJA DIPA revisions fetched", {
      kdsatker,
      kddept,
      kdunit,
      count: revisions.length,
      userId: (req as any)?.user?.id,
    });

    return res.json({
      success: true,
      data: {
        kdsatker,
        kddept,
        kdunit,
        revisions,
      },
    });
  } catch (error: any) {
    (logger as any).error("[satker] Failed to fetch SatuDJA DIPA revisions", {
      error: error?.message,
      stack: error?.stack,
      kdsatker: (req as any)?.params?.kdsatker,
      userId: (req as any)?.user?.id,
    });
    return res.status(500).json({
      success: false,
      message: "Gagal mengambil daftar revisi DIPA dari SatuDJA",
      error: process.env.NODE_ENV === "development" ? error?.message : "Internal server error",
    });
  }
};

/**
 * Proxy a SatuDJA URL through the backend (for POK HTML, DIPA PDF, ADK file).
 * GET /api/v1/satker/satudja-proxy?url=<encoded-satudja-url>
 *
 * This keeps SatuDJA session cookies server-side only.
 */
export const proxySatudjaContent = async (req: Request | any, res: Response | any) => {
  try {
    const rawUrl = String((req as any).query?.url || (req as any).body?.url || "").trim();
    if (!rawUrl) {
      return res.status(400).json({ success: false, message: "url query parameter is required" });
    }

    const inline = (req as any).query?.inline === "true" || (req as any).body?.inline === true;
    const tahun = String((req as any).query?.tahun || (req as any).body?.tahun || "2026").trim();

    // Security: only allow satudja.kemenkeu.go.id domain
    const SATUDJA_BASE = process.env.SATUDJA_BASE_URL || "https://satudja.kemenkeu.go.id";
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      return res.status(400).json({ success: false, message: "Invalid URL format" });
    }

    const allowedHost = new URL(SATUDJA_BASE).hostname;
    if (parsedUrl.hostname !== allowedHost) {
      return res.status(403).json({
        success: false,
        message: "Only satudja.kemenkeu.go.id URLs are allowed",
      });
    }

    (logger as any).info("[satker] SatuDJA proxy request", {
      url: rawUrl,
      inline,
      tahun,
      userId: (req as any)?.user?.id,
    });

    await proxySatudjaUrl(rawUrl, res, inline, tahun);
  } catch (error: any) {
    (logger as any).error("[satker] SatuDJA proxy failed", {
      error: error?.message,
      url: (req as any)?.query?.url,
      userId: (req as any)?.user?.id,
    });

    if (!(res as any).headersSent) {
      return res.status(500).json({
        success: false,
        message: "Gagal mengambil konten dari SatuDJA",
        error: process.env.NODE_ENV === "development" ? error?.message : "Internal server error",
      });
    }
  }
};
