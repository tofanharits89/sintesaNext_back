import sequelizeMonev2025 from "../config/sequelizeMonev2025.js";
import logger from "../config/logger.js";

const MAX_JSON_PAGE_SIZE = 100;
const DEFAULT_JSON_PAGE_SIZE = 50;
const MAX_DOWNLOAD_ROWS = 50000;

function decryptQuery(encryptedQuery) {
  try {
    const decoded = Buffer.from(String(encryptedQuery), "base64").toString(
      "utf8"
    );
    return decodeURIComponent(decoded);
  } catch (err) {
    throw new Error("Invalid encrypted query format");
  }
}

function validateQuery(query) {
  const s = (query || "").toLowerCase().trim();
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
    if (padded.includes(k))
      return { isValid: false, error: "Query contains disallowed keywords" };
  }
  return { isValid: true };
}

// Build RBAC condition based on user role/jurisdiction
function getRbacCondition(user) {
  try {
    if (!user || !user.role) return null;
    const role = String(user.role);
    // Unrestricted roles
    if (
      role === "super_admin" ||
      role === "co_admin" ||
      role === "kantor_pusat"
    ) {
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
function applyRbacToQuery(rawSql, user) {
  const cond = getRbacCondition(user);
  if (!cond) return rawSql;
  if (cond.error) {
    const err = new Error(cond.error);
    err.statusCode = 403;
    throw err;
  }
  const clause = cond.clause;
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
  const candidates = [idxGroup, idxHaving, idxOrder, idxLimit].filter(
    (i) => i >= 0
  );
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

function hasLimitClause(sql) {
  return /\blimit\b/i.test(sql);
}

function stripTrailingOrderBy(sql) {
  // Remove the last ORDER BY ... (naive but practical for wrapping into count subquery)
  // Handles cases like: ORDER BY col ASC, another DESC [LIMIT/OFFSET optional]
  const pattern = /(order\s+by[\s\S]*?)(?=$)/i;
  const m = sql.match(pattern);
  if (!m) return sql;
  // Be conservative: only strip if ORDER BY is at the end (no closing parenthesis afterwards)
  const orderIdx = m.index ?? -1;
  if (orderIdx >= 0) {
    return sql.slice(0, orderIdx).trim();
  }
  return sql;
}

// Columns for which we should compute grand totals
function isSummableColumn(column) {
  if (!column) return false;
  const summables = new Set([
    "PAGU_APBN",
    "PAGU_DIPA",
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

async function runPaged(rawSql, page, pageSize) {
  const safePage = Math.max(1, parseInt(page) || 1);
  const safePageSize = Math.max(
    1,
    Math.min(parseInt(pageSize) || DEFAULT_JSON_PAGE_SIZE, MAX_JSON_PAGE_SIZE)
  );
  const offset = (safePage - 1) * safePageSize;

  // Count
  const countSql = `SELECT COUNT(*) AS cnt FROM (${stripTrailingOrderBy(
    rawSql
  )}) AS t`;

  const start = Date.now();
  const [countRows] = await sequelizeMonev2025.query(countSql, { raw: true });
  const totalCount = Number(countRows?.[0]?.cnt || 0);

  // Data page
  const dataSql = `SELECT * FROM (${rawSql}) AS t LIMIT ${safePageSize} OFFSET ${offset}`;
  const [rows, metadata] = await sequelizeMonev2025.query(dataSql, { raw: true });
  const executionTime = Date.now() - start;

  const data = Array.isArray(rows) ? rows : [];
  const columns = data.length ? Object.keys(data[0]) : [];

  return { data, columns, totalCount, executionTime };
}

async function runGrandTotals(rawSql, columns) {
  if (!Array.isArray(columns) || columns.length === 0) return {};
  const cols = columns.filter(isSummableColumn);
  if (cols.length === 0) return {};
  const selects = cols
    .map((c) => `SUM(COALESCE(t.${c}, 0)) AS ${c}`)
    .join(", ");
  const totalsSql = `SELECT ${selects} FROM (${stripTrailingOrderBy(
    rawSql
  )}) AS t`;
  const [rows] = await sequelizeMonev2025.query(totalsSql, { raw: true });
  const row = Array.isArray(rows) && rows.length ? rows[0] : {};
  const totals = {};
  for (const key of cols) {
    const v = row[key];
    const num = Number(v);
    if (!isNaN(num) && v != null) totals[key] = num;
  }
  return totals;
}

async function runWithCap(rawSql, cap) {
  const finalSql = hasLimitClause(rawSql) ? rawSql : `${rawSql} LIMIT ${cap}`;
  const start = Date.now();
  const [rows] = await sequelizeMonev2025.query(finalSql, { raw: true });
  const executionTime = Date.now() - start;
  const data = Array.isArray(rows) ? rows : [];
  const columns = data.length ? Object.keys(data[0]) : [];
  return { data, columns, executionTime };
}

function toCsv(data, columns) {
  if (!data || !data.length) return "";
  const header = columns.join(",");
  const esc = (v) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };
  const body = data.map((row) => columns.map((c) => esc(row[c])).join(","));
  return [header, ...body].join("\n");
}

export const postInquiryQuery = async (req, res) => {
  try {
    const {
      encryptedQuery,
      format = "json",
      page = 1,
      pageSize = DEFAULT_JSON_PAGE_SIZE,
    } = req.body || {};
    if (!encryptedQuery) {
      return res
        .status(400)
        .json({ success: false, error: "Encrypted query is required" });
    }

    let rawSql = decryptQuery(encryptedQuery);
    const validation = validateQuery(rawSql);
    if (!validation.isValid) {
      return res.status(400).json({ success: false, error: validation.error });
    }

    // Enforce RBAC restriction server-side
    try {
      rawSql = applyRbacToQuery(rawSql, req.user);
    } catch (rbacErr) {
      const status = rbacErr.statusCode || 403;
      return res
        .status(status)
        .json({ success: false, error: rbacErr.message || "Access denied" });
    }

    if (format === "csv") {
      const { data, columns } = await runWithCap(rawSql, MAX_DOWNLOAD_ROWS);
      const csv = toCsv(data, columns);
      res.setHeader("Content-Type", "text/csv");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="query_result_${Date.now()}.csv"`
      );
      return res.status(200).send(csv);
    }

    if (format === "excel") {
      const result = await runWithCap(rawSql, MAX_DOWNLOAD_ROWS);
      return res
        .status(200)
        .json({ success: true, ...result, format: "excel" });
    }

    // Default: JSON with pagination + grand totals across all rows
    const { data, columns, totalCount, executionTime } = await runPaged(
      rawSql,
      page,
      pageSize
    );
    const grandTotals = await runGrandTotals(rawSql, columns);
    const response = {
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
  } catch (err) {
    logger.error("InquiryDataController error", {
      message: err.message,
      stack: err.stack,
    });
    return res
      .status(500)
      .json({ success: false, error: err.message || "Internal server error" });
  }
};

export const getInquiryHealth = async (req, res) => {
  try {
    await sequelizeMonev2025.authenticate();
    return res.status(200).json({
      success: true,
      message: "Inquiry API is healthy",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return res
      .status(500)
      .json({ success: false, error: "Database connection failed" });
  }
};

export default {
  postInquiryQuery,
  getInquiryHealth,
};
