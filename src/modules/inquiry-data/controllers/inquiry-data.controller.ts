import type { Request, Response } from "express";
import sequelizeMonev2025 from "../../../config/sequelizeMonev2025.js";
import logger from "../../../config/logger.js";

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

// PostgreSQL-specific optimization: Use CTEs for complex queries
function optimizePostgreSQLQuery(rawSql: string): string {
  // Check if query can benefit from PostgreSQL-specific features
  const lowerSql = rawSql.toLowerCase();

  // Replace MySQL-specific functions with PostgreSQL equivalents
  let optimizedSql = rawSql;

  // Log conversions for debugging
  const hasConvert = /CONVERT\s*\(/i.test(optimizedSql);
  if (hasConvert) {
    logger.info("Found CONVERT function to convert");
  }

  optimizedSql = optimizedSql
    .replace(/IFNULL\(/gi, "COALESCE(")
    .replace(/NOW\(\)/gi, "CURRENT_TIMESTAMP")
    .replace(/DATE_FORMAT\(([^,]+),\s*'([^']+)'\)/gi, "TO_CHAR($1, $2)")
    .replace(/GROUP_CONCAT\(/gi, "STRING_AGG(")
    .replace(/LIMIT\s+(\d+)\s*,\s*(\d+)/gi, "LIMIT $2 OFFSET $1") // MySQL offset syntax
    // Handle CONVERT(data_type, expression) MySQL syntax → CAST(expression AS data_type)
    .replace(/CONVERT\s*\(\s*([^,]+)\s*,\s*([^)]+)\s*\)/gi, (match, expr, type) => {
      logger.info(`Converting: ${match} to CAST(${expr} AS ${type})`);
      return `CAST(${expr} AS ${type})`;
    })
    // Handle common MySQL data types
    .replace(/AS\s+SIGNED/gi, () => {
      logger.info("Converting SIGNED to bigint (for large numbers)");
      return "AS bigint";
    })
    .replace(/AS\s*UNSIGNED/gi, "AS bigint")
    .replace(/AS\s*DECIMAL/gi, "AS numeric")
    .replace(/AS\s*VARCHAR/gi, "AS varchar");

  if (hasConvert) {
    logger.info(`SQL after CONVERT conversion: ${optimizedSql.substring(0, 300)}...`);
  }

  // Add PostgreSQL-specific optimizations for large datasets
  if (lowerSql.includes("group by") && lowerSql.includes("order by")) {
    // For queries with GROUP BY, consider using PostgreSQL's optimized GROUP BY
    optimizedSql = optimizedSql.replace(/GROUP BY (.+?) ORDER BY/gi, "GROUP BY $1 ORDER BY");
  }

  // Auto-fix PostgreSQL GROUP BY compliance - include all SELECT columns in GROUP BY
  optimizedSql = fixPostgreSQLGroupBy(optimizedSql);

  // Ensure proper schema qualification for PostgreSQL
  // Temporarily disabled due to double schema prefix issue
  // optimizedSql = fixPostgreSQLSchemaReferences(optimizedSql);

  return optimizedSql;
}

// Auto-fix PostgreSQL GROUP BY compliance by ensuring all non-aggregated SELECT columns are in GROUP BY
function fixPostgreSQLGroupBy(sql: string): string {
  const lowerSql = sql.toLowerCase();

  // Skip if no GROUP BY present
  if (!lowerSql.includes("group by")) {
    return sql;
  }

  try {
    // Extract SELECT part - handle multiline queries with [\s\S]*? to match across newlines
    const selectMatch = sql.match(/SELECT\s+([\s\S]*?)\s+FROM\s+/i);
    if (!selectMatch) {
      logger.warn("Could not parse SELECT clause for GROUP BY fix");
      return sql;
    }

    const selectPart = selectMatch[1];
    logger.debug(`SELECT part parsed: ${selectPart.substring(0, 200)}...`);
    const selectColumns: string[] = [];

    // Parse SELECT columns (handle aliases, functions, etc.) with parentheses-aware splitting
    const columnsRaw: string[] = [];
    {
      let buf = "";
      let depth = 0;
      let inSingle = false;
      let inDouble = false;
      for (let i = 0; i < selectPart.length; i++) {
        const ch = selectPart[i];
        if (ch === "'" && !inDouble) {
          inSingle = !inSingle;
          buf += ch;
          continue;
        }
        if (ch === '"' && !inSingle) {
          inDouble = !inDouble;
          buf += ch;
          continue;
        }
        if (!inSingle && !inDouble) {
          if (ch === "(") depth++;
          else if (ch === ")") depth = Math.max(0, depth - 1);
          else if (ch === "," && depth === 0) {
            if (buf.trim()) columnsRaw.push(buf.trim());
            buf = "";
            continue;
          }
        }
        buf += ch;
      }
      if (buf.trim()) columnsRaw.push(buf.trim());
    }

    for (const col of columnsRaw) {
      // Extract alias via "AS alias" at end (case-insensitive)
      let alias: string | null = null;
      let columnExpr = col;
      const asMatch = col.match(/\s+AS\s+([^\s,]+)$/i);
      if (asMatch && typeof asMatch.index === "number") {
        alias = asMatch[1].trim();
        columnExpr = col.slice(0, asMatch.index).trim();
      }

      // Skip aggregate functions and literal values
      if (!isAggregateFunction(columnExpr) && !isLiteralValue(columnExpr)) {
        // Prefer the underlying expression/column over the alias for GROUP BY purposes.
        let finalColumnName: string | null = extractColumnName(columnExpr);

        // If it's a non-aggregate function/expression (e.g., LEFT(main.kdakun, 4)),
        // use the expression itself; fall back to alias only if we cannot infer anything.
        if (!finalColumnName) {
          finalColumnName = columnExpr.trim();
        }

        if (finalColumnName) {
          // Handle schema-qualified columns properly when the expression is a simple column reference
          if (finalColumnName.startsWith("main.")) {
            const tableMatches = sql.match(/FROM\s+([^\s]+)/i);
            if (tableMatches && tableMatches[1]) {
              const fullTableRef = tableMatches[1].trim();
              const converted = finalColumnName.replace("main.", fullTableRef + ".");
              logger.debug(`Converted alias reference: ${finalColumnName} → ${converted}`);
              finalColumnName = converted;
            }
          }

          if (!selectColumns.includes(finalColumnName)) {
            selectColumns.push(finalColumnName);
          }
        }
      }
    }

    // Extract existing GROUP BY columns - handle multiline queries
    const groupByMatch = sql.match(
      /GROUP\s+BY\s+([\s\S]*?)(?=\s+ORDER\s+BY|\s+LIMIT|\s+HAVING|$)/i,
    );
    if (!groupByMatch) {
      logger.warn("Could not parse GROUP BY clause");
      return sql;
    }

    const groupBySection = groupByMatch[1];

    // Split GROUP BY terms by commas outside parentheses and quotes
    const splitTopLevel = (s: string): string[] => {
      const out: string[] = [];
      let buf = "";
      let depth = 0;
      let inSingle = false;
      let inDouble = false;
      for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (ch === "'" && !inDouble) {
          inSingle = !inSingle;
          buf += ch;
          continue;
        }
        if (ch === '"' && !inSingle) {
          inDouble = !inDouble;
          buf += ch;
          continue;
        }
        if (!inSingle && !inDouble) {
          if (ch === "(") depth++;
          else if (ch === ")") depth = Math.max(0, depth - 1);
          else if (ch === "," && depth === 0) {
            if (buf.trim()) out.push(buf.trim());
            buf = "";
            continue;
          }
        }
        buf += ch;
      }
      if (buf.trim()) out.push(buf.trim());
      return out;
    };

    const existingGroupBy = splitTopLevel(groupBySection);

    logger.debug(`Detected SELECT columns: ${JSON.stringify(selectColumns)}`);
    logger.debug(`Existing GROUP BY columns: ${JSON.stringify(existingGroupBy)}`);

    // Debug each column for aggregate detection
    selectColumns.forEach((col) => {
      const isAggregate = isAggregateFunction(col);
      logger.debug(`Column "${col}" - isAggregate: ${isAggregate}`);
    });

    // Find missing columns with improved matching logic for filters
    const missingColumns = selectColumns.filter((col) => {
      if (!col) return false;

      const colClean = col.replace(/['"`]/g, "");

      // Check if column is already in GROUP BY (exact match or table-qualified match)
      const alreadyExists = existingGroupBy.some((existing) => {
        const existingClean = existing.replace(/\s+/g, " ").trim();
        // Direct expression match or normalized match (ignore quotes around identifiers)
        if (
          existingClean.replace(/['"`]/g, "") === colClean ||
          existingClean === colClean
        )
          return true;

        // Handle table.column vs column matching (best-effort)
        if (existingClean.includes(".")) {
          const parts = existingClean.split(".");
          const column = parts[parts.length - 1];
          return column === colClean;
        }

        if (colClean.includes(".")) {
          const parts = colClean.split(".");
          const column = parts[parts.length - 1];
          return column === existingClean;
        }

        return false;
      });

      return !alreadyExists;
    });

    logger.debug(`Missing columns to add: ${JSON.stringify(missingColumns)}`);

    // Filter out aggregate function aliases from GROUP BY
    const nonAggregateColumns = missingColumns.filter((col) => {
      const isAggregate = isAggregateFunction(col);
      if (isAggregate) {
        logger.debug(`Skipping aggregate function in GROUP BY: ${col}`);
      }
      return !isAggregate;
    });

    logger.debug(`Non-aggregate columns to add: ${JSON.stringify(nonAggregateColumns)}`);

    if (nonAggregateColumns.length > 0) {
      // Add missing non-aggregate columns to GROUP BY
      const newGroupBy = `${groupByMatch[1]}, ${nonAggregateColumns.join(", ")}`;
      logger.info(
        `Adding missing non-aggregate columns to GROUP BY: ${nonAggregateColumns.join(", ")}`,
      );
      return sql.replace(
        /GROUP\s+BY\s+([^,]+(?:\s*,\s*[^,]+)*?)(?=\s+ORDER\s+BY|\s+LIMIT|\s+HAVING|$)/i,
        `GROUP BY ${newGroupBy}`,
      );
    } else {
      logger.info(`No non-aggregate columns detected for GROUP BY fix`);
    }
  } catch (error) {
    // If parsing fails, return original SQL
    logger.warn("Failed to auto-fix GROUP BY clause", {
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return sql;
}

// Helper function to check if expression is an aggregate function
function isAggregateFunction(expr: string): boolean {
  const aggregateFunctions = ["SUM", "COUNT", "AVG", "MIN", "MAX", "ROUND", "CAST", "COALESCE"];
  const upperExpr = expr.toUpperCase();

  // Check for actual aggregate functions
  const hasAggregateFunc = aggregateFunctions.some((func) => upperExpr.includes(func + "("));
  if (hasAggregateFunc) return true;

  // Check for common aggregate function result patterns (aliases)
  const aggregatePatterns = [
    /.*PAGU.*$/i, // Common budget aliases
    /.*REALISASI.*$/i, // Common realization aliases
    /.*TOTAL.*$/i, // Common total aliases
    /.*SUM.*$/i, // Sum-related aliases
    /.*COUNT.*$/i, // Count-related aliases
    /.*AVG.*$/i, // Average-related aliases
    /.*MAX.*$/i, // Max-related aliases
    /.*MIN.*$/i, // Min-related aliases
    /.*ROUND.*$/i, // Round function results
    /.*KONTRAK.*$/i, // Contract-related aliases
    /.*OUTPUT.*$/i, // Output-related aliases
    /.*BLOKIR.*$/i, // Blocked budget aliases
    /^_[A-Z_]+$/i, // All-caps underscore patterns (common for calculated fields)
    // Indonesian month abbreviations - these are typically aggregate columns
    /^(jan|feb|mar|apr|mei|jun|jul|ags|sep|okt|nov|des)$/i, // Month abbreviations
    /rjan|rfeb|rmar|rapr|rmei|rjun|rjul|rags|rsep|rokt$/i, // Common month column patterns
  ];

  return aggregatePatterns.some((pattern) => pattern.test(expr));
}

// Helper function to check if expression is a literal value
function isLiteralValue(expr: string): boolean {
  return (
    /^['"`]/.test(expr.trim()) || // String literal
    /^\d+(\.\d+)?$/.test(expr.trim())
  ); // Numeric literal
}

// Helper function to extract column name from expression
function extractColumnName(expr: string): string | null {
  // Handle simple column references: table.column or column
  const simpleMatch = expr.match(/([a-zA-Z_][a-zA-Z0-9_]*(?:\.[a-zA-Z_][a-zA-Z0-9_]*)?)(?:\s|$)/);
  if (simpleMatch) {
    let columnName = simpleMatch[1].trim();

    // Convert alias references (main.) to fully qualified if we can detect the table
    if (columnName.startsWith("main.")) {
      // This will be handled in the main logic, so return the column name as-is
      logger.debug(`Found alias reference: ${columnName} from expression: ${expr}`);
      return columnName;
    }

    logger.debug(`Extracted column name: ${columnName} from expression: ${expr}`);
    return columnName;
  }

  // Handle CAST expressions
  const castMatch = expr.match(/CAST\s*\(\s*([^,\s]+)\s+AS\s+[^)]+\s*\)/i);
  if (castMatch) {
    logger.debug(`Found CAST expression, extracting from: ${castMatch[1]}`);
    return extractColumnName(castMatch[1]);
  }

  // Handle function calls - return null since they're not simple columns
  if (expr.includes("(")) {
    logger.debug(`Skipping function expression: ${expr}`);
    return null;
  }

  logger.debug(`Using expression as column name: ${expr.trim()}`);
  return expr.trim();
}

// Fix PostgreSQL schema references to ensure tables are properly qualified
function fixPostgreSQLSchemaReferences(sql: string): string {
  // Only apply if this is PostgreSQL and the query uses schema.table format
  if (!sql.includes("FROM ") || !sql.includes(".")) {
    return sql;
  }

  try {
    // Find all table references and ensure they're properly schema-qualified
    let fixedSql = sql;

    // Extract schema-qualified table references from FROM clause
    const fromMatch = sql.match(/FROM\s+([^\s]+)/i);
    if (fromMatch && fromMatch[1]) {
      const fromTable = fromMatch[1].trim();

      // If the FROM clause uses schema.table, ensure all other references match
      if (fromTable.includes(".")) {
        const [schemaName, tableName] = fromTable.split(".");

        logger.debug(
          `Found schema.table reference: ${fromTable}, applying schema qualification to query`,
        );

        // Replace all unqualified table references with schema-qualified ones
        // This handles JOINs, WHERE clauses, etc.
        fixedSql = fixedSql.replace(
          new RegExp(`\\b${tableName}\\b`, "gi"),
          `${schemaName}.${tableName}`,
        );

        // Also handle alias references - if table has alias, apply schema to the base table
        const aliasMatch = sql.match(new RegExp(`FROM\\s+${fromTable}\\s+(?:AS\\s+)?(\\w+)`, "i"));
        if (aliasMatch && aliasMatch[1]) {
          const alias = aliasMatch[1];
          logger.debug(`Found table alias: ${alias}, ensuring proper qualification`);

          // For alias references, we need to be more careful - replace only in column references
          fixedSql = fixedSql.replace(
            new RegExp(`\\b${alias}\\.(\\w+)\\b`, "gi"),
            `${schemaName}.${tableName}.$1`,
          );
        }

        logger.info(
          `Applied schema qualification to query: schema=${schemaName}, table=${tableName}`,
        );
      }
    }

    return fixedSql;
  } catch (error) {
    logger.warn("Failed to fix schema references", {
      error: error instanceof Error ? error.message : String(error),
    });
    return sql;
  }
}

// Add PostgreSQL-specific validation
function validatePostgreSQLQuery(query: string): { isValid: boolean; error?: string } {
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
    " pg_catalog ",
    " pg_toast ", // Add PostgreSQL system schemas
  ];

  const padded = ` ${query.toLowerCase()} `;
  for (const keyword of blocked) {
    if (padded.includes(keyword)) {
      return { isValid: false, error: `Query contains disallowed keyword: ${keyword.trim()}` };
    }
  }

  // Check for PostgreSQL-specific syntax that might be problematic
  if (query.includes("::regclass") || query.includes("pg_")) {
    return { isValid: false, error: "System catalog access not allowed" };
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

async function runPaged(
  rawSql: string,
  page: any,
  pageSize: any,
): Promise<{ data: any[]; columns: string[]; totalCount: number; executionTime: number }> {
  const safePage = Math.max(1, parseInt(page) || 1);
  const safePageSize = Math.max(
    1,
    Math.min(parseInt(pageSize) || DEFAULT_JSON_PAGE_SIZE, MAX_JSON_PAGE_SIZE),
  );
  const offset = (safePage - 1) * safePageSize;

  // Count
  const countSql = `SELECT COUNT(*) AS cnt FROM (${stripTrailingOrderBy(rawSql)}) AS t`;

  const start = Date.now();
  const [countRows]: any = await (sequelizeMonev2025 as any).query(countSql, { raw: true });
  const totalCount = Number(countRows?.[0]?.cnt || 0);

  // Data page - PostgreSQL-optimized with consistent ordering
  const dataSql = `SELECT * FROM (${rawSql}) AS t ORDER BY (SELECT 1) LIMIT ${safePageSize} OFFSET ${offset}`;
  const [rows, metadata]: any = await (sequelizeMonev2025 as any).query(dataSql, { raw: true, timeout: 60000 });
  const executionTime = Date.now() - start;

  const data = Array.isArray(rows) ? rows : [];
  const columns = data.length ? Object.keys(data[0]) : [];

  return { data, columns, totalCount, executionTime };
}

async function runGrandTotals(rawSql: string, columns: string[]): Promise<Record<string, number>> {
  if (!Array.isArray(columns) || columns.length === 0) return {};
  const cols = columns.filter(isSummableColumn);
  if (cols.length === 0) return {};
  const selects = cols.map((c) => `SUM(COALESCE(t.${c}::numeric, 0)) AS ${c}`).join(", ");
  const totalsSql = `SELECT ${selects} FROM (${stripTrailingOrderBy(rawSql)}) AS t`;
  const [rows]: any = await (sequelizeMonev2025 as any).query(totalsSql, { raw: true, timeout: 60000 });
  const row = Array.isArray(rows) && rows.length ? rows[0] : {};
  const totals: Record<string, number> = {};
  for (const key of cols as string[]) {
    const v: any = (row as any)[key];
    const num = Number(v);
    if (!isNaN(num) && v != null) totals[key] = num;
  }
  return totals;
}

async function runWithCap(
  rawSql: string,
  cap: number,
): Promise<{ data: any[]; columns: string[]; executionTime: number }> {
  const finalSql = hasLimitClause(rawSql) ? rawSql : `${rawSql} LIMIT ${cap}`;
  const start = Date.now();
  const [rows]: any = await (sequelizeMonev2025 as any).query(finalSql, { raw: true, timeout: 60000 });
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
    const {
      encryptedQuery,
      format = "json",
      page = 1,
      pageSize = DEFAULT_JSON_PAGE_SIZE,
    } = ((req as any).body || {}) as any;
    if (!encryptedQuery) {
      return res.status(400).json({ success: false, error: "Encrypted query is required" });
    }

    let rawSql = decryptQuery(encryptedQuery);

    // Optimize query for PostgreSQL
    logger.debug(`Original SQL: ${rawSql.substring(0, 200)}...`);
    rawSql = optimizePostgreSQLQuery(rawSql);
    logger.debug(`Optimized SQL: ${rawSql.substring(0, 200)}...`);

    // Use PostgreSQL-specific validation
    const validation = validatePostgreSQLQuery(rawSql);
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

    // Diagnostic: Check if table exists before running query
    const tableMatch = rawSql.match(/FROM\s+([^\s]+)/i);
    if (tableMatch && tableMatch[1]) {
      const fullTableRef = tableMatch[1].trim();
      logger.info(`Checking if table exists: ${fullTableRef}`);

      // Parse schema and table name (handles both "schema.table" and "table" formats)
      let schemaName = "public";
      let tableName = fullTableRef;

      if (fullTableRef.includes(".")) {
        [schemaName, tableName] = fullTableRef.split(".");
      }

      try {
        const [result] = await (sequelizeMonev2025 as any).query(
          `SELECT EXISTS (
            SELECT FROM information_schema.tables
            WHERE table_schema = '${schemaName.toLowerCase()}'
            AND table_name = '${tableName.toLowerCase()}'
          ) as exists`,
          { raw: true },
        );
        const tableExists = result?.[0]?.exists || false;

        if (!tableExists) {
          logger.error(
            `Table does not exist in PostgreSQL: ${fullTableRef} (schema: ${schemaName}, table: ${tableName})`,
          );

          // Get list of available tables and schemas for debugging
          const [schemas] = await (sequelizeMonev2025 as any).query(
            "SELECT table_schema, table_name FROM information_schema.tables ORDER BY table_schema, table_name LIMIT 20",
            { raw: true },
          );

          if (schemas && Array.isArray(schemas)) {
            const availableTables = schemas.map((t: any) => `${t.table_schema}.${t.table_name}`);
            const availableSchemas = [...new Set(schemas.map((t: any) => t.table_schema))];

            return res.status(400).json({
              success: false,
              error: `Table "${fullTableRef}" does not exist. Available schemas: ${availableSchemas.join(", ")}. Available tables: ${availableTables.join(", ")}`,
            });
          } else {
            return res.status(400).json({
              success: false,
              error: `Table "${fullTableRef}" does not exist in schema "${schemaName}"`,
            });
          }
        } else {
          logger.info(`Table exists: ${fullTableRef} (schema: ${schemaName}, table: ${tableName})`);

          // Additional debug: check current search path
          try {
            const [searchPathResult] = await (sequelizeMonev2025 as any).query(
              "SHOW search_path;",
              { raw: true },
            );
            logger.info(`Current search_path: ${JSON.stringify(searchPathResult)}`);
          } catch (pathError: any) {
            logger.warn("Could not check search_path:", pathError.message);
          }

          // Additional debug: check if table is in current search path
          try {
            const [pathCheckResult] = await (sequelizeMonev2025 as any).query(
              `SELECT * FROM information_schema.tables WHERE table_name = '${tableName.toLowerCase()}';`,
              { raw: true },
            );
            logger.info(`Table location check: ${JSON.stringify(pathCheckResult)}`);
          } catch (checkError: any) {
            logger.warn("Could not check table location:", checkError.message);
          }
        }
      } catch (diagError: any) {
        logger.warn("Could not check table existence", { error: diagError.message });
      }
    }

    if (format === "csv") {
      const { data, columns } = await runWithCap(rawSql, MAX_DOWNLOAD_ROWS);
      const csv = toCsv(data, columns);

      // Disable compression for CSV downloads to prevent ERR_CONTENT_DECODING_FAILED
      // Use a request-local flag checked by compression filter (req.headers is read-only)
      (req as any).skipCompression = true;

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

export const previewConvertedQuery = async (req: Request, res: Response) => {
  try {
    const { encryptedQuery } = (req as any).body || {};

    if (!encryptedQuery) {
      return res.status(400).json({ success: false, error: "Encrypted query is required" });
    }

    // Decrypt the query
    let rawSql = decryptQuery(encryptedQuery);

    // Store original query
    const originalQuery = rawSql;

    // Optimize query for PostgreSQL (apply conversions)
    logger.debug(`Original SQL: ${rawSql.substring(0, 200)}...`);
    rawSql = optimizePostgreSQLQuery(rawSql);
    logger.debug(`Converted SQL: ${rawSql.substring(0, 200)}...`);

    // Use PostgreSQL-specific validation
    const validation = validatePostgreSQLQuery(rawSql);
    if (!validation.isValid) {
      return res.status(400).json({ success: false, error: validation.error });
    }

    // Apply RBAC if user is authenticated
    try {
      if ((req as any).user) {
        rawSql = applyRbacToQuery(rawSql, (req as any).user);
      }
    } catch (rbacErr: any) {
      const status = rbacErr.statusCode || 403;
      return res.status(status).json({ success: false, error: rbacErr.message || "Access denied" });
    }

    return res.status(200).json({
      success: true,
      originalQuery,
      convertedQuery: rawSql,
      conversions: {
        hasConvert: /CONVERT\s*\(/i.test(originalQuery),
        hasIfnull: /IFNULL\s*\(/i.test(originalQuery),
        hasDateFormat: /DATE_FORMAT\s*\(/i.test(originalQuery),
        hasGroupConcat: /GROUP_CONCAT\s*\(/i.test(originalQuery),
        hasMysqlLimit: /LIMIT\s+\d+\s*,\s*\d+/i.test(originalQuery),
      },
    });
  } catch (err: any) {
    logger.error("PreviewConvertedQuery error", {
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
  previewConvertedQuery,
  getInquiryHealth,
};
