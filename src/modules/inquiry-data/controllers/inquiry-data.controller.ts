import type { Request, Response } from "express";
import sequelizeMonev2025 from '../../../config/sequelizeMonev2025.js';
import logger from '../../../config/logger.js';

const MAX_JSON_PAGE_SIZE = 100;
const DEFAULT_JSON_PAGE_SIZE = 50;
const MAX_DOWNLOAD_ROWS = 50000;

function decryptQuery(encryptedQuery: unknown): string {
  try {
    const decoded = Buffer.from(String(encryptedQuery), "base64").toString("utf8");
    return decodeURIComponent(decoded);
  } catch (err: any) {
    throw new Error("Invalid encrypted query format");
  }
}

function validateQuery(query: unknown): { isValid: boolean; error?: string } {
  const s = (String(query) || "").toLowerCase().trim();
  if (!s.startsWith("select")) {
    return { isValid: false, error: "Only SELECT queries are allowed" };
  }
  const blocked = [
    " drop ",
    " delete ",
    " insert ",
    " update ",
    " alter ",
    " create ",
    " truncate ",
    " into outfile ",
    " load_file ",
    " information_schema ",
    " performance_schema ",
  ];
  const padded = ` ${s} `;
  for (const k of blocked) {
    if (padded.includes(k)) return { isValid: false, error: "Query contains disallowed keywords" };
  }
  return { isValid: true };
}

// Build RBAC condition based on user role/jurisdiction
function getRbacCondition(user: any): null | { clause?: string; error?: string } {
  try {
    if (!user || !user.role) return null;
    const role = String(user.role);
    // Unrestricted roles
    if (role === "super_admin" || role === "co_admin" || role === "kantor_pusat") {
      return null;
    }
    // Kanwil restriction
    if (role === "kanwil_djpb") {
      const kd = user.kd_kanwil || user.kdkanwil || user.kdKanwil;
      if (!kd) {
        return { error: "Missing kd_kanwil for kanwil user" };
      }
      const safeVal = String(kd).replace(/'/g, "''");
      return { clause: `main.kdkanwil = '${safeVal}'` };
    }
    // KPPN restriction
    if (role === "kppn") {
      const kd = user.kd_kppn || user.kdkppn || user.kdKppn;
      if (!kd) {
        return { error: "Missing kd_kppn for kppn user" };
      }
      const safeVal = String(kd).replace(/'/g, "''");
      return { clause: `main.kdkppn = '${safeVal}'` };
    }
    // Other roles: currently no restriction
    return null;
  } catch (e) {
    return null;
  }
}

// Inject RBAC WHERE clause into the SQL just before GROUP BY/ORDER BY (or end)
function applyRbacToQuery(rawSql: string, user: any): string {
  const cond = getRbacCondition(user);
  if (!cond) return rawSql;
  if ((cond as any).error) {
    const err: any = new Error((cond as any).error);
    err.statusCode = 403;
    throw err;
  }
  const clause = (cond as any).clause;
  if (!clause) return rawSql;

  // Normalize SQL (strip trailing semicolons)
  let sql = String(rawSql).replace(/;+\s*$/g, "");
  const lower = sql.toLowerCase();

  // Find keyword positions using regex (handles newlines/extra spaces)
  const idxGroup = lower.search(/\bgroup\s+by\b/);
  const idxOrder = lower.search(/\border\s+by\b/);
  const idxLimit = lower.search(/\blimit\b/);
  const idxHaving = lower.search(/\bhaving\b/);

  // Determine insertion point (before GROUP BY / HAVING / ORDER BY / LIMIT if present)
  let insertAt = sql.length;
  const candidates = [idxGroup, idxHaving, idxOrder, idxLimit].filter((i) => i >= 0);
  if (candidates.length > 0) {
    insertAt = Math.min(...candidates);
  }

  const idxWhere = lower.search(/\bwhere\b/);
  const hasWhere = idxWhere >= 0 && idxWhere < insertAt;

  const before = sql.slice(0, insertAt).trimEnd();
  const after = sql.slice(insertAt);
  const glue = hasWhere ? ` AND (${clause}) ` : ` WHERE (${clause}) `;

  return `${before}${glue}${after}`;
}

function hasLimitClause(sql: string): boolean {
  return /\blimit\b/i.test(sql);
}

function stripTrailingOrderBy(sql: string): string {
  // Remove the last ORDER BY ... (naive but practical for wrapping into count subquery)
  // Handles cases like: ORDER BY col ASC, another DESC [LIMIT/OFFSET optional]
  const pattern = /(order\s+by[\s\S]*?)(?=$)/i;
  const m = sql.match(pattern);
  if (!m) return sql;
  // Be conservative: only strip if ORDER BY is at the end (no closing parenthesis afterwards)
  const orderIdx = (m as any).index ?? -1;
  if (orderIdx >= 0) {
    return sql.slice(0, orderIdx).trim();
  }
  return sql;
}

// Columns for which we should compute grand totals
function isSummableColumn(column: unknown): boolean {
  if (!column) return false;
  const summables = new Set([
    "PAGU_APBN",
    "PAGU_DIPA",
    "PAGU", // Add PAGU for RKAKL Detail
    "REALISASI",
    "BLOKIR",
    "JAN",
    "FEB",
    "MAR",
    "APR",
    "MEI",
    "JUN",
    "JUL",
    "AGS",
    "SEP",
    "OKT",
    "NOV",
    "DES",
  ]);
  return summables.has(String(column).toUpperCase());
}

async function runPaged(rawSql: string, page: any, pageSize: any): Promise<{ data: any[]; columns: string[]; totalCount: number; executionTime: number }> {
  const safePage = Math.max(1, parseInt(page) || 1);
  const safePageSize = Math.max(1, Math.min(parseInt(pageSize) || DEFAULT_JSON_PAGE_SIZE, MAX_JSON_PAGE_SIZE));
  const offset = (safePage - 1) * safePageSize;

  // Count
  const countSql = `SELECT COUNT(*) AS cnt FROM (${stripTrailingOrderBy(rawSql)}) AS t`;

  const start = Date.now();
  const [countRows]: any = await (sequelizeMonev2025 as any).query(countSql, { raw: true });
  const totalCount = Number(countRows?.[0]?.cnt || 0);

  // Data page
  const dataSql = `SELECT * FROM (${rawSql}) AS t LIMIT ${safePageSize} OFFSET ${offset}`;
  const [rows, metadata]: any = await (sequelizeMonev2025 as any).query(dataSql, { raw: true });
  const executionTime = Date.now() - start;

  const data = Array.isArray(rows) ? rows : [];
  const columns = data.length ? Object.keys(data[0]) : [];

  return { data, columns, totalCount, executionTime };
}

async function runGrandTotals(rawSql: string, columns: string[]): Promise<Record<string, number>> {
  if (!Array.isArray(columns) || columns.length === 0) return {};
  const cols = columns.filter(isSummableColumn);
  if (cols.length === 0) return {};
  const selects = cols.map((c) => `SUM(COALESCE(t.${c}, 0)) AS ${c}`).join(", ");
  const totalsSql = `SELECT ${selects} FROM (${stripTrailingOrderBy(rawSql)}) AS t`;
  const [rows]: any = await (sequelizeMonev2025 as any).query(totalsSql, { raw: true });
  const row = Array.isArray(rows) && rows.length ? rows[0] : {};
  const totals: Record<string, number> = {};
  for (const key of cols as string[]) {
    const v: any = (row as any)[key];
    const num = Number(v);
    if (!isNaN(num) && v != null) totals[key] = num;
  }
  return totals;
}

async function runWithCap(rawSql: string, cap: number): Promise<{ data: any[]; columns: string[]; executionTime: number }> {
  const finalSql = hasLimitClause(rawSql) ? rawSql : `${rawSql} LIMIT ${cap}`;
  const start = Date.now();
  const [rows]: any = await (sequelizeMonev2025 as any).query(finalSql, { raw: true });
  const executionTime = Date.now() - start;
  const data = Array.isArray(rows) ? rows : [];
  const columns = data.length ? Object.keys(data[0]) : [];
  return { data, columns, executionTime };
}

function toCsv(data: any[], columns: string[]): string {
  if (!data || !data.length) return "";
  const header = columns.join(",");
  const esc = (v: any) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };
  const body = data.map((row) => columns.map((c) => esc((row as any)[c])).join(","));
  return [header, ...body].join("\n");
}

export const postInquiryQuery = async (req: Request, res: Response) => {
  try {
    const { encryptedQuery, format = "json", page = 1, pageSize = DEFAULT_JSON_PAGE_SIZE } =
      ((req as any).body || {}) as any;
    if (!encryptedQuery) {
      return res.status(400).json({ success: false, error: "Encrypted query is required" });
    }

    let rawSql = decryptQuery(encryptedQuery);
    const validation = validateQuery(rawSql);
    if (!validation.isValid) {
      return res.status(400).json({ success: false, error: validation.error });
    }

    // Enforce RBAC restriction server-side
    try {
      rawSql = applyRbacToQuery(rawSql, (req as any).user);
    } catch (rbacErr: any) {
      const status = rbacErr.statusCode || 403;
      return res.status(status).json({ success: false, error: rbacErr.message || "Access denied" });
    }

    if (format === "csv") {
      const { data, columns } = await runWithCap(rawSql, MAX_DOWNLOAD_ROWS);
      const csv = toCsv(data, columns);
      
      // Disable compression for CSV downloads to prevent ERR_CONTENT_DECODING_FAILED
      // Set x-no-compression header before compression middleware processes the response
      (req as any).headers["x-no-compression"] = "1";
      
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="query_result_${Date.now()}.csv"`);
      res.setHeader("Content-Length", Buffer.byteLength(csv, "utf8").toString());
      res.setHeader("Cache-Control", "no-cache");
      
      return res.status(200).send(csv);
    }

    if (format === "excel") {
      const result = await runWithCap(rawSql, MAX_DOWNLOAD_ROWS);
      return res.status(200).json({ success: true, ...result, format: "excel" });
    }

    // Default: JSON with pagination + grand totals across all rows
    const { data, columns, totalCount, executionTime } = await runPaged(rawSql, page, pageSize);
    const grandTotals = await runGrandTotals(rawSql, columns);
    const response: any = {
      success: true,
      data,
      columns,
      rowCount: data.length,
      totalCount,
      executionTime,
      grandTotals,
    };
    if (process.env.NODE_ENV !== "production") {
      response.query = rawSql;
    }
    return res.status(200).json(response);
  } catch (err: any) {
    logger.error("InquiryDataController error", {
      message: err.message,
      stack: err.stack,
    });
    return res.status(500).json({ success: false, error: err.message || "Internal server error" });
  }
};

export const getInquiryHealth = async (req: Request, res: Response) => {
  try {
    await (sequelizeMonev2025 as any).authenticate();
    return res.status(200).json({
      success: true,
      message: "Inquiry API is healthy",
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: "Database connection failed" });
  }
};

export default {
  postInquiryQuery,
  getInquiryHealth,
};
